/**
 * Comparison of a new deployment with the v1 snapshot, shared by the rehearsal and the production script.
 */
const hre = require("hardhat");
const fs = require("fs");
const path = require("path");
const { NOT_REPLAYED, verifiedArea } = require("./import");
const { takeSnapshot } = require("./snapshot");

const { ethers } = hre;

// Expected differences between v1 and v2, see loadExpectedDifferences.
const DEFAULT_EXPECTED = path.join(__dirname, "../../migration/expected-differences.json");
const ERA0_EXPECTED = path.join(__dirname, "../../migration/era0/expected-differences.json");

// Values that legitimately differ between deployments.
const IGNORED_SCALARS = new Set(["owner", "migrator"]);

function replaceAddresses(value, map) {
  if (typeof value === "string") return map[value.toLowerCase()] ?? value;
  if (Array.isArray(value)) return value.map((item) => replaceAddresses(item, map));
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [
        key
          .split(":")
          .map((part) => map[part.toLowerCase()] ?? part)
          .join(":"),
        replaceAddresses(item, map),
      ])
    );
  }
  return value;
}

function diff(expected, actual, prefix, out) {
  if (JSON.stringify(expected) === JSON.stringify(actual)) return;
  const isObject = (value) => value && typeof value === "object" && !Array.isArray(value);
  if (isObject(expected) && isObject(actual)) {
    for (const key of new Set([...Object.keys(expected), ...Object.keys(actual)])) {
      diff(expected[key], actual[key], `${prefix}.${key}`, out);
    }
    return;
  }
  out.push({ path: prefix, expected, actual });
}

function compareState(v1, v2, map, options) {
  const report = {};
  for (const name of Object.keys(v1.state)) {
    if (options.skipContracts.has(name)) continue;
    const expected = replaceAddresses(v1.state[name], map);
    const actual = v2.state[name];
    const out = [];
    for (const section of ["scalars", "mappings", "storage"]) {
      const e = { ...(expected[section] || {}) };
      const a = { ...(actual[section] || {}) };
      if (section === "scalars") for (const key of IGNORED_SCALARS) delete e[key], delete a[key];
      if (section === "mappings") {
        for (const key of Object.keys(a)) if (!(key in e)) delete a[key];
        // Permission views (can*, is*, has*, waited*) of addresses that are not users, such as the migrator.
        for (const [fn, entries] of Object.entries(a)) {
          if (!/^(can|is|has|waited)/.test(fn)) continue;
          a[fn] = Object.fromEntries(Object.entries(entries).filter(([key]) => key in (e[fn] || {})));
        }
      }
      diff(e, a, `${name}.${section}`, out);
    }
    if (out.length) report[name] = out;
  }
  return report;
}

function compareEvents(v1, v2) {
  const report = {};
  for (const name of Object.keys(v1.meta.addresses)) {
    const skip = new Set([...NOT_REPLAYED["*"], ...(NOT_REPLAYED[name] || [])]);
    const key = (event) => JSON.stringify([event.topics, event.data]);
    const expected = v1.events.filter((event) => event.contract === name && !skip.has(event.event)).map(key);
    const actual = v2.events
      .filter((event) => event.contract === name && !skip.has(event.event) && event.event !== "MigrationClosed")
      .map(key);
    if (JSON.stringify(expected) !== JSON.stringify(actual)) {
      report[name] = { expected: expected.length, actual: actual.length };
    }
  }
  return report;
}

/**
 * Reads the new deployment with the snapshot reader and compares it with v1.
 * @param v1 Snapshot loaded with loadSnapshot.
 * @param addresses Contract name => address of the new deployment.
 * @param options.skipContracts Contract names left out of the state comparison.
 * @param options.includeEra0 Also read era 0 (era 0 scenario).
 * @returns { stateReport, eventsReport }
 */
async function verifyDeployment(v1, addresses, options = {}) {
  const map = {};
  for (const [name, address] of Object.entries(v1.meta.addresses)) map[address.toLowerCase()] = addresses[name];
  const extraAddresses = [...new Set([...(v1.meta.addressList || []), ...v1.events.map((event) => event.from)])].map(
    (address) => map[address.toLowerCase()] ?? address
  );
  const v2Addresses = Object.fromEntries(Object.keys(v1.meta.addresses).map((name) => [name, addresses[name]]));

  const v2 = await takeSnapshot({
    provider: new ethers.BrowserProvider(hre.network.provider),
    addresses: v2Addresses,
    block: options.block ?? (await ethers.provider.getBlockNumber()),
    extraAddresses,
    checkCreationBlock: false,
    includeEra0: options.includeEra0,
  });

  const stateReport = compareState(v1, v2, map, { skipContracts: options.skipContracts || new Set() });
  // The verified area must be the sum of the areas that a denial or an invalidation can subtract from it.
  const regenerators = v2.state.RegeneratorRules;
  const areaSum = verifiedArea(regenerators);
  if (regenerators.scalars.verifiedArea !== areaSum) {
    (stateReport.RegeneratorRules ||= []).push({
      path: "RegeneratorRules.verifiedArea (sum of the verified regenerators)",
      expected: areaSum,
      actual: regenerators.scalars.verifiedArea,
    });
  }

  return {
    stateReport,
    eventsReport: compareEvents(v1, v2),
  };
}

/**
 * Loads the expected differences between v1 and v2. Paths and v2 values may name a contract of the new deployment
 * between braces, such as {SupporterRules}, replaced by its address. `v2: null` means the value is absent in v2.
 * When two files list the same path, the last one applies.
 * @param file JSON file with a `differences` array of { path, v1, v2, reason }.
 * @param addresses Contract name => address of the new deployment.
 */
function loadExpectedDifferences(file, addresses) {
  const { differences } = JSON.parse(fs.readFileSync(file, "utf8"));
  const resolve = (text, item) =>
    text.replace(/\{(\w+)\}/g, (match, name) => {
      if (!addresses[name]) throw new Error(`${file}: unknown contract ${name} in ${item.path}`);
      return addresses[name];
    });
  return differences.map((item) => ({
    ...item,
    path: resolve(item.path, item),
    v2: typeof item.v2 === "string" ? resolve(item.v2, item) : item.v2,
  }));
}

/**
 * Splits the state report into expected and unexpected differences. A difference is expected only when its path and
 * both values match an entry of the list. Entries of the list that do not show up are reported as missing.
 */
function classifyDifferences(stateReport, expected = []) {
  const byPath = new Map(expected.map((item) => [item.path.toLowerCase(), item]));
  const seen = new Set();
  const matched = [];
  const unexpected = {};
  const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
  for (const [name, items] of Object.entries(stateReport)) {
    for (const item of items) {
      const entry = byPath.get(item.path.toLowerCase());
      if (entry && same(entry.v1, item.expected) && same(entry.v2, item.actual)) {
        seen.add(item.path.toLowerCase());
        matched.push(item);
      } else {
        (unexpected[name] ||= []).push(item);
      }
    }
  }
  const missing = expected.filter((item) => !seen.has(item.path.toLowerCase()));
  return { matched, unexpected, missing };
}

/**
 * Prints the comparison and returns the number of problems: unexpected state differences, expected differences that
 * did not show up and event differences. Zero means the deployment reproduces v1 as planned.
 * @param report Result of verifyDeployment.
 * @param options.expected Expected differences, from loadExpectedDifferences.
 * @param options.limit Maximum items printed per contract (MIGRATION_REPORT_LIMIT). Default: all.
 */
function printReport({ stateReport, eventsReport }, options = {}) {
  const limit = Number(options.limit ?? process.env.MIGRATION_REPORT_LIMIT ?? Infinity);
  const { matched, unexpected, missing } = classifyDifferences(stateReport, options.expected);
  const show = (value) => (value === undefined || value === null ? "absent" : JSON.stringify(value));

  console.log(`\n=== Expected differences: ${matched.length} ===`);
  console.log("\n=== Unexpected state differences ===");
  for (const [name, items] of Object.entries(unexpected)) {
    console.log(`${name}: ${items.length}`);
    for (const item of items.slice(0, limit)) {
      console.log(`  ${item.path}\n    v1: ${show(item.expected)}\n    v2: ${show(item.actual)}`);
    }
    if (items.length > limit) console.log(`  ... ${items.length - limit} more (MIGRATION_REPORT_LIMIT=${limit})`);
  }
  if (missing.length) {
    console.log("\n=== Expected differences that did not show up ===");
    for (const item of missing) console.log(`  ${item.path}\n    v1: ${show(item.v1)}\n    v2: ${show(item.v2)}`);
  }
  console.log("\n=== Event differences ===");
  for (const [name, item] of Object.entries(eventsReport)) {
    console.log(`${name}: v1 ${item.expected}, v2 ${item.actual}`);
  }

  const unexpectedCount = Object.values(unexpected).reduce((total, items) => total + items.length, 0);
  const problems = unexpectedCount + missing.length + Object.keys(eventsReport).length;
  console.log(problems ? `\nProblems: ${problems}` : "\nNo unexpected differences");
  return problems;
}

/**
 * Verifies a deployment against v1 and fails when the report has any problem.
 * @param v1 Snapshot loaded with loadSnapshot.
 * @param addresses Contract name => address of the new deployment.
 * @param options Options of verifyDeployment, plus `expectedFiles`, the expected differences files. Default:
 * MIGRATION_EXPECTED (comma separated), else migration/expected-differences.json, plus
 * migration/era0/expected-differences.json in the era 0 scenario.
 */
async function verifyOrFail(v1, addresses, options = {}) {
  const files =
    options.expectedFiles ??
    (process.env.MIGRATION_EXPECTED
      ? process.env.MIGRATION_EXPECTED.split(",").filter(Boolean)
      : [DEFAULT_EXPECTED, ...(options.includeEra0 ? [ERA0_EXPECTED] : [])]);
  const expected = files.flatMap((file) => loadExpectedDifferences(file, addresses));
  console.log(`Expected differences: ${files.join(", ")}`);
  const problems = printReport(await verifyDeployment(v1, addresses, options), { expected });
  if (problems) throw new Error(`Verification failed, problems: ${problems}`);
}

module.exports = {
  verifyDeployment,
  verifyOrFail,
  printReport,
  loadExpectedDifferences,
  classifyDifferences,
  compareState,
  compareEvents,
};
