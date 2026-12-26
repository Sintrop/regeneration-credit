const { userTypes } = require("./shared/user_types");
const { addVoterLevel } = require("./shared/voter_level");
const { expect } = require("chai");

const { advanceBlock } = require("./shared/advance_block");
const { ethers } = require("hardhat");
const { voteRulesDeployed } = require("./shared/vote_rules_deployed");
const { deployMockContract } = require("@clrfund/waffle-mock-contract");
const { ZERO_ADDRESS } = require("./shared/zeroAddress");

describe("ContributorRules", (accounts) => {
  let instance;
  let communityRules;
  let contributorPool;
  let regenerationCredit;
  let validationRules;
  let researcherRules;
  let developerRules;
  let owner,
    contr1Address,
    contr2Address,
    contr3Address,
    user1Address,
    user2Address,
    user3Address,
    user4Address,
    user5Address,
    user6Address,
    user7Address,
    user8Address,
    user9Address,
    anyAddress;

  let contributorPoolParams = {
    totalTokens: "7500000000000000000000000",
    halving: 12,
    blocksPerEra: 150,
  };

  const timeBetweenWorks = 10;

  const addContributor = async (name, from) => {
    await instance.connect(from).addContributor(name, "photoURL");
  };

  // A contributor that votes needs one valid work. It gets a level without publishing, so the ids and
  // counters of the works under test do not change.
  const giveVoterLevel = async (from) => {
    await addVoterLevel(instance, "getContributor", from.address ?? from);
  };

  const addVoterContributor = async (name, from) => {
    await addContributor(name, from);
    await giveVoterLevel(from);
  };

  const addResearcher = async (name, from) => {
    await researcherRules.connect(from).addResearcher(name, "photoURL");
    // A voter needs at least one valid work.
    await researcherRules.connect(from).addResearch("title", "thesis", "file");
  };

  const addDeveloper = async (name, from) => {
    await developerRules.connect(from).addDeveloper(name, "photoURL");
    // A voter needs at least one valid work.
    await developerRules.connect(from).addReport("description", "report");
  };

  const addActivist = async (name, from) => {
    await activistRules.connect(from).addActivist(name, "photoURL");
  };

  const addContribution = async (from) => {
    await instance.connect(from).addContribution("title", "thesis");
  };

  const addInvitation = async (inviter, invited, userType, from) => {
    await communityRules.setContractCall(owner, owner, ethers.ZeroAddress);
    await communityRules.connect(from).addInvitation(inviter, invited, userType);
    await communityRules.setContractCall(instance.target, owner, ethers.ZeroAddress);
  };

  beforeEach(async () => {
    [
      owner,
      contr1Address,
      contr2Address,
      contr3Address,
      user1Address,
      user2Address,
      user3Address,
      user4Address,
      user5Address,
      user6Address,
      user7Address,
      user8Address,
      user9Address,
      anyAddress,
    ] = await ethers.getSigners();

    const validatorRulesDeployed = await voteRulesDeployed();

    // Voters of the other types publish a work when they register.
    await validatorRulesDeployed.researcherPool.newAllowedCaller(validatorRulesDeployed.researcherRules.target);
    await validatorRulesDeployed.researcherPool.setContractCall(validatorRulesDeployed.researcherRules.target);
    await validatorRulesDeployed.developerPool.newAllowedCaller(validatorRulesDeployed.developerRules.target);
    await validatorRulesDeployed.developerPool.setContractCall(validatorRulesDeployed.developerRules.target);

    regenerationCredit = validatorRulesDeployed.regenerationCredit;
    communityRules = validatorRulesDeployed.communityRules;
    instance = validatorRulesDeployed.contributorRules;
    validationRules = validatorRulesDeployed.validationRules;
    contributorPool = validatorRulesDeployed.contributorPool;
    researcherPool = validatorRulesDeployed.researcherPool;
    developerRules = validatorRulesDeployed.developerRules;
    researcherRules = validatorRulesDeployed.researcherRules;
    activistRules = validatorRulesDeployed.activistRules;

    await communityRules.newAllowedCaller(instance.target);
    await communityRules.newAllowedCaller(owner);
    await communityRules.newAllowedCaller(validationRules.target);
    await communityRules.newAllowedCaller(developerRules.target);
    await communityRules.newAllowedCaller(researcherRules.target);
    await communityRules.newAllowedCaller(activistRules.target);
    await contributorPool.newAllowedCaller(instance.target);
    await validationRules.newAllowedCaller(instance.target);
    await validationRules.newAllowedCaller(owner);
    await instance.newAllowedCaller(validationRules.target);
    await instance.newAllowedCaller(owner);
    await regenerationCredit.addContractPool(contributorPool.target, "40000000000000000000000000");

    await instance.setContractCall(validationRules.target);
    await contributorPool.setContractCall(instance);
    await researcherPool.setContractCall(researcherRules.target);

    await addInvitation(owner, contr1Address, userTypes.Contributor, owner);
  });

  describe(".fields", () => {
    it("should have fields", async () => {
      await addContributor("Contributor A", contr1Address);
      const contributor = await instance.getContributor(contr1Address);

      expect(contributor.id).to.equal("1");
      expect(contributor.contributorWallet).to.equal(contr1Address.address);
      expect(contributor.name).to.equal("Contributor A");
      expect(contributor.proofPhoto).to.equal("photoURL");
      expect(contributor.totalContributions).to.equal(0);

      expect(contributor.pool.level).to.equal(0);
      expect(contributor.pool.currentEra).to.equal(1);
    });
  });

  describe("#addContributor", () => {
    context("when is not invited", () => {
      it("should return error message", async () => {
        await expect(addContributor("Contributor C", contr3Address)).to.be.revertedWith("Invalid invitation");
      });
    });

    context("when is invited", () => {
      context("when contributor exists", () => {
        it("should return error message", async () => {
          await addContributor("Contributor A", contr1Address);

          await expect(addContributor("Contributor A", contr1Address)).to.be.revertedWith("User already exists");
        });
      });

      context("when contributor does not exist", () => {
        context("when max limit is not reached", () => {
          it("should add contributor", async () => {
            await addContributor("Contributor A", contr1Address);
            const contributor = await instance.getContributor(contr1Address);

            expect(contributor.contributorWallet).to.equal(contr1Address.address);
          });

          it("should increment contributorsCount after create contributor", async () => {
            await addContributor("Contributor A", contr1Address);
            const contributorsCount = await communityRules.userTypesCount(userTypes.Contributor);

            expect(contributorsCount).to.equal(1);
          });

          it("should add created contributor in userType contract as a CONTRIBUTOR", async () => {
            await addContributor("Contributor A", contr1Address);

            const userType = await communityRules.getUser(contr1Address);
            const CONTRIBUTOR = 5;

            expect(userType).to.equal(CONTRIBUTOR);
          });

          it("should add created contributor with initial level equal 0", async () => {
            await addContributor("Contributor A", contr1Address);

            const contributor = await instance.getContributor(contr1Address);

            expect(contributor.pool.level).to.equal(0);
          });

          it("should add created contributor with initial currentEra equal currentContractEra", async () => {
            await addContributor("Contributor A", contr1Address);

            const contributor = await instance.getContributor(contr1Address);

            expect(contributor.pool.currentEra).to.equal(1);
          });
        });

        context("when max limit is reached", () => {
          beforeEach(async () => {
            const communityRulesMock = await hre.artifacts.readArtifact("CommunityRules");
            let { _, abi: communityRulesAbi } = communityRulesMock;

            communityRules = await deployMockContract(owner, communityRulesAbi);

            const contributorRulesContractDependencies = {
              communityRulesAddress: communityRules.target,
              contributorPoolAddress: contributorPool.target,
              validationRulesAddress: validationRules.target,
              voteRulesAddress: ZERO_ADDRESS,
            };

            await instance.setContractInterfaces(contributorRulesContractDependencies);

            await communityRules.mock.userTypesCount.returns(16001);
          });

          it("should return error message", async () => {
            await expect(addContributor("Contributor A", contr1Address)).to.be.revertedWith("Max user limit");
          });
        });
      });
    });
  });

  describe("addContribution", () => {
    beforeEach(async () => {
      await addContributor("Contributor A", contr1Address);
    });

    context("with contributor", () => {
      context("when have time to validator analysis", () => {
        context("when have not waited timeBetweenWorks", () => {
          beforeEach(async () => {
            await instance.connect(contr1Address).addContribution("description", "contribution");
          });

          it("should return error message", async () => {
            await expect(
              instance.connect(contr1Address).addContribution("description", "contribution")
            ).to.be.revertedWith("Can't publish yet");
          });
        });

        context("when have waited timeBetweenWorks", () => {
          beforeEach(async () => {
            await instance.connect(contr1Address).addContribution("description", "contribution");
          });

          it("should add contribution", async () => {
            await advanceBlock(timeBetweenWorks);
            await instance.connect(contr1Address).addContribution("description", "contribution");
            const contribution = await instance.contributions(2);
            expect(contribution.id).to.equal(2);
          });
        });

        context("when don't have contribution", () => {
          beforeEach(async () => {
            await instance.connect(contr1Address).addContribution("description", "contribution");
          });

          it("add contribution id", async () => {
            const contribution = await instance.contributions(1, contr1Address);

            expect(contribution.id).to.equal(1);
          });

          it("add contribution user", async () => {
            const contribution = await instance.contributions(1, contr1Address);

            expect(contribution.user).to.equal(contr1Address);
          });

          it("add level to contributor", async () => {
            const contributor = await instance.getContributor(contr1Address);

            expect(contributor.pool.level).to.equal(1);
          });

          it("should increment contributions count", async () => {
            const contributor = await instance.getContributor(contr1Address);

            expect(contributor.totalContributions).to.equal(1);
          });

          it("add level to era", async () => {
            const eraLevels = await contributorPool.eraLevels(1, contr1Address);

            expect(eraLevels).to.equal(1);
          });

          it("add user to contribution", async () => {
            const contribution = await instance.contributions(1, contr1Address);

            expect(contribution.user).to.equal(contr1Address.address);
          });

          it("increment contributiosCount", async () => {
            const contributionsCount = await instance.contributionsCount();

            expect(contributionsCount).to.equal(1);
          });

          it("increment totalActiveLevels", async () => {
            const totalActiveLevels = await instance.totalActiveLevels();

            expect(totalActiveLevels).to.equal(1);
          });

          context("when adding contribution to eras", () => {
            beforeEach(async () => {
              await advanceBlock(contributorPoolParams.blocksPerEra);

              await instance.connect(contr1Address).addContribution("description", "contribution");
            });

            it("eras 1 must have 1 level", async () => {
              const eraLevels = await contributorPool.eraLevels(1, contr1Address);

              expect(eraLevels).to.equal(1);
            });

            it("eras 2 must have 1 level", async () => {
              const eraLevels = await contributorPool.eraLevels(2, contr1Address);

              expect(eraLevels).to.equal(1);
            });
          });
        });
      });

      context("when do not have time to validator analysis", () => {
        beforeEach(async () => {
          await advanceBlock(115);
        });

        it("should return error message", async () => {
          await expect(
            instance.connect(contr1Address).addContribution("description", "contribution")
          ).to.be.revertedWith("Wait until next era to add contribution");
        });
      });
    });

    context("without contributor", () => {
      it("should return error message", async () => {
        await expect(instance.connect(owner).addContribution("description", "contribution")).to.be.revertedWith(
          "Only Contributor"
        );
      });
    });
  });

  describe("#getContribution", () => {
    beforeEach(async () => {
      await addContributor("Contributor A", contr1Address);
      await instance.connect(contr1Address).addContribution("description", "contribution");
    });

    it("should have fields", async () => {
      const contribution = await instance.getContribution(1);

      expect(contribution.id).to.equal("1");
      expect(contribution.era).to.equal("1");
      expect(contribution.user).to.equal(contr1Address.address);
      expect(contribution.report).to.equal("contribution");
    });
  });

  describe("#getContributionsIds", () => {
    beforeEach(async () => {
      await addContributor("Contributor A", contr1Address);
      await instance.connect(contr1Address).addContribution("description", "contribution");
    });

    it("should have id associated", async () => {
      const userIds = await instance.connect(contr2Address).getContributionsIds(contr1Address);

      expect(userIds.length).to.equal(1);
    });
  });

  describe("#canSendInvite", () => {
    beforeEach(async () => {
      await addContributor("Contributor A", contr1Address);
    });

    context("without a valid contribution", () => {
      it("returns false", async () => {
        expect(await instance.canSendInvite(contr1Address)).to.eq(false);
      });
    });

    context("with a valid contribution", () => {
      it("returns true", async () => {
        await instance.connect(contr1Address).addContribution("description", "contribution");

        expect(await instance.canSendInvite(contr1Address)).to.eq(true);
      });
    });
  });

  describe("#getContributor", () => {
    it("should return a contributor", async () => {
      await addContributor("Contributor A", contr1Address);

      const contributor = await instance.getContributor(contr1Address);

      expect(contributor.contributorWallet).to.equal(contr1Address.address);
    });
  });

  describe("#withdraw", () => {
    context("when is contributor", () => {
      beforeEach(async () => {
        await addContributor("Contributor A", contr1Address);
      });

      context("when can withdraw tokens", () => {
        context("when is unique contributor in era with 1 level", () => {
          context("when Contributor is in era 1 and contract is in era 2", () => {
            beforeEach(async () => {
              await instance.connect(contr1Address).addContribution("description", "contribution");

              await advanceBlock(contributorPoolParams.blocksPerEra + 2);
              await instance.connect(contr1Address).withdraw();
            });

            it("should add contributor to era 2", async () => {
              const contributor = await instance.getContributor(contr1Address);

              expect(contributor.pool.currentEra).to.equal(2);
            });

            it("should withdraw all tokens from era", async () => {
              let balanceOf = await regenerationCredit.balanceOf(contr1Address);

              let tokensBalance = 1666666666666666666666666n;

              expect(balanceOf).to.equal(tokensBalance);
            });
          });
        });

        context("when has two contrs in the era", () => {
          beforeEach(async () => {
            await addInvitation(owner, contr2Address, userTypes.Contributor, owner);
            await addContributor("Contributor B", contr2Address);
          });

          context("with same levels", () => {
            context("when Contributors is in era 1 and contract is in era 2", () => {
              beforeEach(async () => {
                await instance.connect(contr1Address).addContribution("description", "contribution");
                await instance.connect(contr2Address).addContribution("description", "contribution");

                await advanceBlock(contributorPoolParams.blocksPerEra + 2);
                await instance.connect(contr1Address).withdraw();
                await instance.connect(contr2Address).withdraw();
              });

              it("should add contributor1 to era 2", async () => {
                const contributor = await instance.getContributor(contr1Address);

                expect(contributor.pool.currentEra).to.equal(2);
              });

              it("should add contributor2 to era 2", async () => {
                const contributor = await instance.getContributor(contr1Address);

                expect(contributor.pool.currentEra).to.equal(2);
              });

              it("contributor1 balance must be 833333333333333333333333", async () => {
                let balanceOf = await regenerationCredit.balanceOf(contr1Address);

                let tokensPerEra = 833333333333333333333333n;

                expect(balanceOf).to.equal(tokensPerEra);
              });

              it("contributor2 balance must be 833333333333333333333333", async () => {
                let balanceOf = await regenerationCredit.balanceOf(contr2Address);

                let tokensPerEra = 833333333333333333333333n;

                expect(balanceOf).to.equal(tokensPerEra);
              });
            });
          });
        });

        context("when can withdraw only to one era and try withdraw again", () => {
          beforeEach(async () => {
            await instance.connect(contr1Address).addContribution("description", "contribution");
            await advanceBlock(contributorPoolParams.blocksPerEra + 2);
            await instance.connect(contr1Address).withdraw();
          });

          it("should return error message", async () => {
            await expect(instance.connect(contr1Address).withdraw()).to.be.revertedWith(
              "Not eligible to withdraw for this era"
            );
          });
        });

        context("when can withdraw to two eras and try withdraw again", () => {
          beforeEach(async () => {
            await instance.connect(contr1Address).addContribution("description", "contribution");
            await advanceBlock(contributorPoolParams.blocksPerEra + 2);

            await instance.connect(contr1Address).addContribution("description", "contribution");
            await advanceBlock(contributorPoolParams.blocksPerEra + 2);

            await instance.connect(contr1Address).withdraw();
            await instance.connect(contr1Address).withdraw();
          });

          it("should can withdraw in two eras", async () => {
            let balanceOf = await regenerationCredit.balanceOf(contr1Address);
            let tokensPerEra = 3333333333333333333333332n;

            expect(balanceOf).to.equal(tokensPerEra);
          });
        });
      });

      context("when can't withdraw tokens", () => {
        it("should return error message", async () => {
          await expect(instance.connect(contr1Address).withdraw()).to.be.revertedWith(
            "Not eligible to withdraw for this era"
          );
        });
      });
    });

    context("when is not contributor", () => {
      it("should return error message", async () => {
        await expect(instance.connect(contr1Address).withdraw()).to.be.revertedWith("Pool only to contributor");
      });
    });
  });

  describe("addContributionValidation", () => {
    context("when trying to vote on an already invalidated contribution", () => {
      beforeEach(async () => {
        await addInvitation(owner, user1Address, userTypes.Developer, owner);
        await addInvitation(owner, user2Address, userTypes.Developer, owner);
        await addInvitation(owner, user3Address, userTypes.Developer, owner);

        await addContributor("Contributor A", contr1Address);
        await addContribution(contr1Address);

        await addDeveloper("User A", user1Address);
        await addDeveloper("User B", user2Address);
        await addDeveloper("User C", user3Address);

        await addInvitation(owner, user4Address, userTypes.Developer, owner);
        await addDeveloper("User D", user4Address);
        await instance.connect(user1Address).addContributionValidation(1, "justification");
        await instance.connect(user2Address).addContributionValidation(1, "justification");
        await instance.connect(user4Address).addContributionValidation(1, "justification");
      });

      it("should revert because the contribution is no longer valid", async () => {
        await expect(instance.connect(user3Address).addContributionValidation(1, "justification")).to.be.revertedWith(
          "Penalties already applied"
        );
      });
    });

    context("with developer", () => {
      beforeEach(async () => {
        await addInvitation(owner, user1Address, userTypes.Developer, owner);
        await addInvitation(owner, user2Address, userTypes.Developer, owner);
        await addInvitation(owner, user3Address, userTypes.Developer, owner);
        await addInvitation(owner, user4Address, userTypes.Developer, owner);

        await addDeveloper("User A", user1Address);
        await addContributor("Contributor A", contr1Address);
      });

      context("with valid contribution", () => {
        context("when contribution must be invalidated", () => {
          beforeEach(async () => {
            await addContribution(contr1Address);

            await addDeveloper("User B", user2Address);
            await addDeveloper("User C", user3Address);
            await addDeveloper("User D", user4Address);

            await instance.connect(user1Address).addContributionValidation(1, "justification");
            await instance.connect(user2Address).addContributionValidation(1, "justification");
            await instance.connect(user3Address).addContributionValidation(1, "justification");
          });

          it("set valid field to false", async () => {
            const contribution = await instance.contributions(1);

            expect(contribution.valid).to.eq(false);
          });

          it("populate invalidatedAt field", async () => {
            const contribution = await instance.contributions(1);

            expect(contribution.invalidatedAt).to.above(0);
          });

          it("set maxPenalties to reseacher", async () => {
            const totalPenalties = await instance.totalPenalties(contr1Address);

            expect(totalPenalties).to.eq(1);
          });

          it("user type must be RESEARCHER yet", async () => {
            const userType = await communityRules.getUser(contr1Address);

            expect(userType).to.eq(userTypes.Contributor);
          });

          it("must remove one pool level from current era", async () => {
            const contribution = await instance.contributions(1);

            const eraLevels = await contributorPool.eraLevels(contribution.era, contr1Address);

            expect(eraLevels).to.eq(0);
          });

          it("must decrement contributionsCount in one", async () => {
            const contributionsCount = await instance.contributionsCount();

            expect(contributionsCount).to.eq(0);
          });

          it("must decrement totalActiveLevels in one", async () => {
            const totalActiveLevels = await instance.totalActiveLevels();

            expect(totalActiveLevels).to.eq(0);
          });

          it("should set contributionPenalized to true to prevent double penalties", async () => {
            expect(await instance.contributionPenalized(1)).to.be.true;
          });

          it("should not grant a validation point before the claim", async () => {
            expect(await validationRules.validationPoints(user1Address)).to.equal(0);
          });

          it("should grant a validation point when the voter claims it", async () => {
            await instance.connect(user1Address).claimValidationPoint(1);

            expect(await validationRules.validationPoints(user1Address)).to.equal(1);
            expect(await instance.validationPointClaimed(1, user1Address)).to.equal(true);
          });

          it("should grant one point to each voter that claims it", async () => {
            await instance.connect(user1Address).claimValidationPoint(1);
            await instance.connect(user2Address).claimValidationPoint(1);

            expect(await validationRules.validationPoints(user1Address)).to.equal(1);
            expect(await validationRules.validationPoints(user2Address)).to.equal(1);
          });

          it("should not grant the same point twice", async () => {
            await instance.connect(user1Address).claimValidationPoint(1);

            await expect(instance.connect(user1Address).claimValidationPoint(1)).to.be.revertedWith(
              "Point already claimed"
            );
          });

          it("should not grant a point to who did not vote", async () => {
            await expect(instance.connect(owner).claimValidationPoint(1)).to.be.revertedWith("No vote");
          });
        });

        context("when contribution must not be invalidated", () => {
          beforeEach(async () => {
            await addContribution(contr1Address);

            await addDeveloper("User B", user2Address);
            await addDeveloper("User C", user3Address);
            await addDeveloper("User D", user4Address);

            await instance.connect(user1Address).addContributionValidation(1, "justification");
          });

          it("valid field is true", async () => {
            const contribution = await instance.contributions(1);

            expect(contribution.valid).to.eq(true);
          });

          it("invalidatedAt is equal 0", async () => {
            const contribution = await instance.contributions(1);

            expect(contribution.invalidatedAt).to.eq(0);
          });

          it("contributor totalPenalties is 0", async () => {
            const totalPenalties = await instance.totalPenalties(contr1Address);

            expect(totalPenalties).to.eq(0);
          });

          it("reseacher pool level is 1", async () => {
            const contribution = await instance.contributions(1);

            const eraLevels = await contributorPool.eraLevels(contribution.era, contr1Address);

            expect(eraLevels).to.eq(1);
          });

          it("should keep contributionPenalized to false", async () => {
            expect(await instance.contributionPenalized(1)).to.be.false;
          });
        });
      });

      context("when contributor reach max maxPenalties", () => {
        beforeEach(async () => {
          await addDeveloper("User B", user2Address);
          await addDeveloper("User C", user3Address);

          await addInvitation(owner, contr2Address, userTypes.Contributor, owner);
          await addContributor("Contributor B", contr2Address);

          await addContribution(contr1Address);

          await instance.connect(user1Address).addContributionValidation(1, "justification");
          await instance.connect(user2Address).addContributionValidation(1, "justification");
          await instance.connect(user3Address).addContributionValidation(1, "justification");

          await advanceBlock(contributorPoolParams.blocksPerEra);

          await addContribution(contr1Address);
          await instance.connect(user1Address).addContributionValidation(2, "justification");
          await instance.connect(user3Address).addContributionValidation(2, "justification");
          await instance.connect(user2Address).addContributionValidation(2, "justification");

          await advanceBlock(contributorPoolParams.blocksPerEra);
          await communityRules.setContractCall(owner, validationRules.target, ethers.ZeroAddress);

          await addContribution(contr1Address);

          await advanceBlock(10);

          await addContribution(contr1Address);
          await addContribution(contr2Address);

          await instance.connect(user1Address).addContributionValidation(3, "justification");
          await instance.connect(user2Address).addContributionValidation(3, "justification");
          await instance.connect(user3Address).addContributionValidation(3, "justification");
        });

        it("user type must be DENIED", async () => {
          const isDenied = await communityRules.isDenied(contr1Address);

          expect(isDenied).to.eq(true);
        });

        it("should apply a penalty to the contributor's inviter", async () => {
          // Check if the inviter's penalty count has been incremented
          const inviterPenalties = await communityRules.inviterPenalties(owner);
          expect(inviterPenalties).to.eq(1);
        });

        it("should remove all pool levels for the denied contributor", async () => {
          // The `removePoolLevels(user, true)` function should zero out the contributor's levels
          const contribution = await instance.contributions(3);

          const poolLevels = await contributorPool.eraLevels(contribution.era, contr1Address);
          expect(poolLevels).to.equal(0);
        });

        it("Remove invalidated contribution level from contributor", async () => {
          const contributor = await instance.getContributor(contr1Address);

          expect(contributor.pool.level).to.eq(1);
        });

        it("remove all contributor levels from totalActiveLevels", async () => {
          const totalActiveLevels = await instance.totalActiveLevels();

          expect(totalActiveLevels).to.equal(1);
        });

        context("when another valid contribution of the denied contributor is invalidated", () => {
          beforeEach(async () => {
            await advanceBlock(10);
            await instance.connect(user3Address).addContributionValidation(4, "justification");
            await instance.connect(user2Address).addContributionValidation(4, "justification");
            await instance.connect(user1Address).addContributionValidation(4, "justification");
          });

          it("should not remove levels from totalActiveLevels again", async () => {
            const totalActiveLevels = await instance.totalActiveLevels();

            expect(totalActiveLevels).to.equal(1);
          });

          it("should remove the invalidated contribution level from contributor", async () => {
            const contributor = await instance.getContributor(contr1Address);

            expect(contributor.pool.level).to.eq(0);
          });
        });
      });

      context("with invalid contribution", () => {
        context("when current era is different from contribution created era", () => {
          beforeEach(async () => {
            await addContribution(contr1Address);

            await advanceBlock(contributorPoolParams.blocksPerEra);
          });

          it("should return error message", async () => {
            await expect(
              instance.connect(user1Address).addContributionValidation(1, "justification")
            ).to.be.revertedWith("This contribution is not VALID");
          });
        });

        context("when contribution is invalidated", () => {
          beforeEach(async () => {
            await addDeveloper("User B", user2Address);
            await addDeveloper("User C", user3Address);

            await addContribution(contr1Address);

            await addDeveloper("User D", user4Address);
            await instance.connect(user1Address).addContributionValidation(1, "justification");
            await instance.connect(user2Address).addContributionValidation(1, "justification");
            await instance.connect(user4Address).addContributionValidation(1, "justification");
          });

          it("should return error message", async () => {
            await expect(
              instance.connect(user3Address).addContributionValidation(1, "justification")
            ).to.be.revertedWith("Penalties already applied");
          });
        });

        context("when contribution do not exists", () => {
          it("should return error message", async () => {
            await expect(
              instance.connect(user1Address).addContributionValidation(0, "justification")
            ).to.be.revertedWith("This contribution is not VALID");
          });
        });
      });
    });

    context("with researcher", () => {
      beforeEach(async () => {
        await addInvitation(owner, user1Address, userTypes.Researcher, owner);
        await addInvitation(owner, user2Address, userTypes.Researcher, owner);
        await addInvitation(owner, user3Address, userTypes.Researcher, owner);
        await addInvitation(owner, user4Address, userTypes.Researcher, owner);
        await addInvitation(owner, user5Address, userTypes.Researcher, owner);
        await addInvitation(owner, user6Address, userTypes.Researcher, owner);
        await addInvitation(owner, user7Address, userTypes.Researcher, owner);
        await addInvitation(owner, user8Address, userTypes.Researcher, owner);
        await addInvitation(owner, user9Address, userTypes.Researcher, owner);

        await addResearcher("User A", user1Address);
        await addContributor("User", contr1Address);
      });

      context("with valid contribution", () => {
        context("when contribution must be invalidated", () => {
          beforeEach(async () => {
            await instance.connect(contr1Address).addContribution("description", "contribution");

            await addResearcher("User B", user2Address);
            await addResearcher("User C", user3Address);
            await addResearcher("User D", user4Address);

            await instance.connect(user1Address).addContributionValidation(1, "justification");
            await instance.connect(user2Address).addContributionValidation(1, "justification");
            await instance.connect(user3Address).addContributionValidation(1, "justification");
          });

          it("set valid field to false", async () => {
            const contribution = await instance.contributions(1);

            expect(contribution.valid).to.eq(false);
          });

          it("populate invalidatedAt field", async () => {
            const contribution = await instance.contributions(1);

            expect(contribution.invalidatedAt).to.above(0);
          });

          it("set maxPenalties to contributor", async () => {
            const totalPenalties = await instance.totalPenalties(contr1Address);

            expect(totalPenalties).to.eq(1);
          });

          it("user type must be CONTRIBUTOR yet", async () => {
            const userType = await communityRules.getUser(contr1Address);

            expect(userType).to.eq(userTypes.Contributor);
          });

          it("must remove one pool level from current era", async () => {
            const contribution = await instance.contributions(1);
            const eraLevels = await contributorPool.eraLevels(contribution.era, contr1Address);

            expect(eraLevels).to.eq(0);
          });

          it("do not must decrement contributionsTotalCount", async () => {
            const contributionsTotalCount = await instance.contributionsTotalCount();

            expect(contributionsTotalCount).to.eq(1);
          });

          it("must decrement contributionsCount in one", async () => {
            const contributionsCount = await instance.contributionsCount();

            expect(contributionsCount).to.eq(0);
          });
        });

        context("when contribution must not be invalidated", () => {
          beforeEach(async () => {
            await instance.connect(contr1Address).addContribution("description", "contribution");

            await addResearcher("User B", user2Address);

            await instance.connect(user1Address).addContributionValidation(1, "justification");
          });

          it("valid field is true", async () => {
            const contribution = await instance.contributions(1);

            expect(contribution.valid).to.eq(true);
          });

          it("invalidatedAt is equal 0", async () => {
            const contribution = await instance.contributions(1);

            expect(contribution.invalidatedAt).to.eq(0);
          });

          it("contributor totalPenalties is 0", async () => {
            const totalPenalties = await instance.totalPenalties(contr1Address);

            expect(totalPenalties).to.eq(0);
          });

          it("contributor pool level is 1", async () => {
            const contribution = await instance.contributions(1);
            const eraLevels = await contributorPool.eraLevels(contribution.era, contr1Address);

            expect(eraLevels).to.eq(1);
          });
        });
      });

      context("when contributor reach max maxPenalties", () => {
        beforeEach(async () => {
          // Start at the beginning of an era, so every work of this context is voted in the same era.
          await advanceBlock(Number(await instance.nextEraIn()));

          await researcherRules.connect(user2Address).addResearcher("User B", "photoURL");
          await researcherRules.connect(user3Address).addResearcher("User C", "photoURL");
          await researcherRules.connect(user4Address).addResearcher("User D", "photoURL");
          await researcherRules.connect(user5Address).addResearcher("User E", "photoURL");
          await researcherRules.connect(user6Address).addResearcher("User F", "photoURL");
          await researcherRules.connect(user7Address).addResearcher("User G", "photoURL");
          await researcherRules.connect(user8Address).addResearcher("User H", "photoURL");
          await researcherRules.connect(user9Address).addResearcher("User I", "photoURL");

          await instance.connect(contr1Address).addContribution("description", "contribution");

          await advanceBlock(10);

          await instance.connect(contr1Address).addContribution("description", "contribution");

          await advanceBlock(10);

          await instance.connect(contr1Address).addContribution("description", "contribution");

          await researcherRules.connect(user1Address).addResearch("description", "contribution", "file");
          await researcherRules.connect(user2Address).addResearch("description", "contribution", "file");
          await researcherRules.connect(user3Address).addResearch("description", "contribution", "file");
          await researcherRules.connect(user4Address).addResearch("description", "contribution", "file");
          await researcherRules.connect(user5Address).addResearch("description", "contribution", "file");
          await researcherRules.connect(user6Address).addResearch("description", "contribution", "file");
          await researcherRules.connect(user7Address).addResearch("description", "contribution", "file");
          await researcherRules.connect(user8Address).addResearch("description", "contribution", "file");
          await researcherRules.connect(user9Address).addResearch("description", "contribution", "file");

          await advanceBlock(10);

          await researcherRules.connect(user1Address).addResearch("description", "contribution", "file");
          await researcherRules.connect(user2Address).addResearch("description", "contribution", "file");
          await researcherRules.connect(user3Address).addResearch("description", "contribution", "file");
          await researcherRules.connect(user4Address).addResearch("description", "contribution", "file");
          await researcherRules.connect(user5Address).addResearch("description", "contribution", "file");
          await researcherRules.connect(user6Address).addResearch("description", "contribution", "file");

          await advanceBlock(10);

          await researcherRules.connect(user1Address).addResearch("description", "contribution", "file");
          await researcherRules.connect(user2Address).addResearch("description", "contribution", "file");
          await researcherRules.connect(user3Address).addResearch("description", "contribution", "file");
          await researcherRules.connect(user4Address).addResearch("description", "contribution", "file");
          await researcherRules.connect(user5Address).addResearch("description", "contribution", "file");
          await researcherRules.connect(user6Address).addResearch("description", "contribution", "file");

          await instance.connect(user2Address).addContributionValidation(1, "justification");
          await instance.connect(user3Address).addContributionValidation(1, "justification");
          await instance.connect(user5Address).addContributionValidation(1, "justification");

          await instance.connect(user1Address).addContributionValidation(2, "justification");
          await instance.connect(user4Address).addContributionValidation(2, "justification");
          await instance.connect(user6Address).addContributionValidation(2, "justification");

          await advanceBlock(10);
          await communityRules.setContractCall(owner, validationRules.target, ethers.ZeroAddress);

          await instance.connect(user5Address).addContributionValidation(3, "justification");
          await instance.connect(user2Address).addContributionValidation(3, "justification");
          await instance.connect(user3Address).addContributionValidation(3, "justification");
        });

        it("user type must be DENIED", async () => {
          const isDenied = await communityRules.isDenied(contr1Address);

          expect(isDenied).to.eq(true);
        });
      });

      context("with invalid contribution", () => {
        context("when current era is different from contribution created era", () => {
          beforeEach(async () => {
            await instance.connect(contr1Address).addContribution("description", "contribution");

            await advanceBlock(contributorPoolParams.blocksPerEra);
          });

          it("should return error message", async () => {
            await expect(
              instance.connect(user1Address).addContributionValidation(1, "justification")
            ).to.be.revertedWith("This contribution is not VALID");
          });
        });

        context("when contribution is invalidated", () => {
          beforeEach(async () => {
            await instance.connect(contr1Address).addContribution("description", "contribution");

            await addResearcher("User B", user2Address);
            await addResearcher("User C", user3Address);
            await addResearcher("User D", user4Address);

            await instance.connect(user1Address).addContributionValidation(1, "justification");
            await instance.connect(user2Address).addContributionValidation(1, "justification");
            await instance.connect(user4Address).addContributionValidation(1, "justification");
          });

          it("should return error message", async () => {
            await expect(
              instance.connect(user3Address).addContributionValidation(1, "justification")
            ).to.be.revertedWith("Penalties already applied");
          });
        });

        context("when contribution do not exists", () => {
          it("should return error message", async () => {
            await expect(
              instance.connect(user1Address).addContributionValidation(0, "justification")
            ).to.be.revertedWith("This contribution is not VALID");
          });
        });
      });
    });

    context("with contributor", () => {
      beforeEach(async () => {
        await addInvitation(owner, user1Address, userTypes.Contributor, owner);
        await addInvitation(owner, user2Address, userTypes.Contributor, owner);
        await addInvitation(owner, user3Address, userTypes.Contributor, owner);
        await addInvitation(owner, user4Address, userTypes.Contributor, owner);
        await addInvitation(owner, user5Address, userTypes.Contributor, owner);
        await addInvitation(owner, user6Address, userTypes.Contributor, owner);
        await addInvitation(owner, user7Address, userTypes.Contributor, owner);
        await addInvitation(owner, user8Address, userTypes.Contributor, owner);
        await addInvitation(owner, user9Address, userTypes.Contributor, owner);

        await addContributor("User A", user1Address);
        await addContributor("User", contr1Address);
      });

      context("with valid contribution", () => {
        // User A votes in these contexts.
        beforeEach(async () => {
          await giveVoterLevel(user1Address);
        });
        context("when contribution must be invalidated", () => {
          beforeEach(async () => {
            await instance.connect(contr1Address).addContribution("description", "contribution");

            await addVoterContributor("User B", user2Address);
            await addVoterContributor("User C", user3Address);
            await addVoterContributor("User D", user4Address);

            await instance.connect(user1Address).addContributionValidation(1, "justification");
            await instance.connect(user2Address).addContributionValidation(1, "justification");
            await instance.connect(contr1Address).addContributionValidation(1, "justification");
          });

          it("set valid field to false", async () => {
            const contribution = await instance.contributions(1);

            expect(contribution.valid).to.eq(false);
          });

          it("populate invalidatedAt field", async () => {
            const contribution = await instance.contributions(1);

            expect(contribution.invalidatedAt).to.above(0);
          });

          it("set maxPenalties to contributor", async () => {
            const totalPenalties = await instance.totalPenalties(contr1Address);

            expect(totalPenalties).to.eq(1);
          });

          it("user type must be CONTRIBUTOR yet", async () => {
            const userType = await communityRules.getUser(contr1Address);

            expect(userType).to.eq(userTypes.Contributor);
          });

          it("must remove one pool level from current era", async () => {
            const contribution = await instance.contributions(1);
            const eraLevels = await contributorPool.eraLevels(contribution.era, contr1Address);

            expect(eraLevels).to.eq(0);
          });

          it("do not must decrement contributionsTotalCount", async () => {
            const contributionsTotalCount = await instance.contributionsTotalCount();

            expect(contributionsTotalCount).to.eq(1);
          });

          it("must decrement contributionsCount in one", async () => {
            const contributionsCount = await instance.contributionsCount();

            expect(contributionsCount).to.eq(0);
          });
        });

        context("when contribution must not be invalidated", () => {
          beforeEach(async () => {
            await instance.connect(contr1Address).addContribution("description", "contribution");

            await addVoterContributor("User B", user2Address);

            await instance.connect(user1Address).addContributionValidation(1, "justification");
          });

          it("valid field is true", async () => {
            const contribution = await instance.contributions(1);

            expect(contribution.valid).to.eq(true);
          });

          it("invalidatedAt is equal 0", async () => {
            const contribution = await instance.contributions(1);

            expect(contribution.invalidatedAt).to.eq(0);
          });

          it("contributor totalPenalties is 0", async () => {
            const totalPenalties = await instance.totalPenalties(contr1Address);

            expect(totalPenalties).to.eq(0);
          });

          it("contributor pool level is 1", async () => {
            const contribution = await instance.contributions(1);
            const eraLevels = await contributorPool.eraLevels(contribution.era, contr1Address);

            expect(eraLevels).to.eq(1);
          });
        });
      });

      context("when contributor reach max maxPenalties", () => {
        beforeEach(async () => {
          // Start at the beginning of an era, so every work of this context is voted in the same era.
          await advanceBlock(Number(await instance.nextEraIn()));

          await addVoterContributor("User B", user2Address);
          await addVoterContributor("User C", user3Address);
          await addVoterContributor("User D", user4Address);
          await addVoterContributor("User E", user5Address);
          await addVoterContributor("User F", user6Address);
          await addVoterContributor("User G", user7Address);
          await addVoterContributor("User H", user8Address);
          await addVoterContributor("User I", user9Address);

          await instance.connect(contr1Address).addContribution("description", "contribution");

          await advanceBlock(10);

          await instance.connect(contr1Address).addContribution("description", "contribution");

          await advanceBlock(10);

          await instance.connect(contr1Address).addContribution("description", "contribution");

          await instance.connect(user1Address).addContribution("description", "contribution");
          await instance.connect(user2Address).addContribution("description", "contribution");
          await instance.connect(user3Address).addContribution("description", "contribution");
          await instance.connect(user4Address).addContribution("description", "contribution");
          await instance.connect(user5Address).addContribution("description", "contribution");
          await instance.connect(user6Address).addContribution("description", "contribution");
          await instance.connect(user7Address).addContribution("description", "contribution");
          await instance.connect(user8Address).addContribution("description", "contribution");
          await instance.connect(user9Address).addContribution("description", "contribution");

          await advanceBlock(10);

          await instance.connect(user1Address).addContribution("description", "contribution");
          await instance.connect(user2Address).addContribution("description", "contribution");
          await instance.connect(user3Address).addContribution("description", "contribution");
          await instance.connect(user4Address).addContribution("description", "contribution");
          await instance.connect(user5Address).addContribution("description", "contribution");
          await instance.connect(user6Address).addContribution("description", "contribution");

          await advanceBlock(10);

          await instance.connect(user1Address).addContribution("description", "contribution");
          await instance.connect(user2Address).addContribution("description", "contribution");
          await instance.connect(user3Address).addContribution("description", "contribution");
          await instance.connect(user4Address).addContribution("description", "contribution");
          await instance.connect(user5Address).addContribution("description", "contribution");
          await instance.connect(user6Address).addContribution("description", "contribution");

          await instance.connect(user2Address).addContributionValidation(1, "justification");
          await instance.connect(user3Address).addContributionValidation(1, "justification");
          await instance.connect(user5Address).addContributionValidation(1, "justification");

          await instance.connect(user1Address).addContributionValidation(2, "justification");
          await instance.connect(user4Address).addContributionValidation(2, "justification");
          await instance.connect(user6Address).addContributionValidation(2, "justification");

          await advanceBlock(10);
          await communityRules.setContractCall(owner, validationRules.target, ethers.ZeroAddress);

          await instance.connect(user5Address).addContributionValidation(3, "justification");
          await instance.connect(user2Address).addContributionValidation(3, "justification");
          await instance.connect(user3Address).addContributionValidation(3, "justification");
        });

        it("user type must be DENIED", async () => {
          const isDenied = await communityRules.isDenied(contr1Address);

          expect(isDenied).to.eq(true);
        });
      });

      context("with invalid contribution", () => {
        // User A votes in these contexts.
        beforeEach(async () => {
          await giveVoterLevel(user1Address);
        });
        context("when current era is different from contribution created era", () => {
          beforeEach(async () => {
            await instance.connect(contr1Address).addContribution("description", "contribution");

            await advanceBlock(contributorPoolParams.blocksPerEra);
          });

          it("should return error message", async () => {
            await expect(
              instance.connect(user1Address).addContributionValidation(1, "justification")
            ).to.be.revertedWith("This contribution is not VALID");
          });
        });

        context("when contribution is invalidated", () => {
          beforeEach(async () => {
            await instance.connect(contr1Address).addContribution("description", "contribution");

            await addVoterContributor("User B", user2Address);
            await addVoterContributor("User C", user3Address);
            await addVoterContributor("User D", user4Address);

            await instance.connect(user1Address).addContributionValidation(1, "justification");
            await instance.connect(user2Address).addContributionValidation(1, "justification");
            await instance.connect(contr1Address).addContributionValidation(1, "justification");
          });

          it("should return error message", async () => {
            await expect(
              instance.connect(user3Address).addContributionValidation(1, "justification")
            ).to.be.revertedWith("Penalties already applied");
          });
        });

        context("when contribution do not exists", () => {
          it("should return error message", async () => {
            await expect(
              instance.connect(user1Address).addContributionValidation(0, "justification")
            ).to.be.revertedWith("This contribution is not VALID");
          });
        });
      });
    });

    context("without validator", () => {
      it("should return error message", async () => {
        await expect(instance.connect(owner).addContributionValidation(1, "justification")).to.be.revertedWith(
          "Not a voter user"
        );
      });
    });
  });

  describe("#removePoolLevels", () => {
    beforeEach(async () => {
      await addInvitation(owner, contr2Address, userTypes.Contributor, owner);

      await addContributor("Contributor  A", contr1Address);
      await addContributor("Contributor  B", contr2Address);

      await addContribution(contr1Address);
      await addContribution(contr2Address);

      await advanceBlock(contributorPoolParams.blocksPerEra);

      await addContribution(contr1Address);

      await instance.setContractCall(owner);
    });

    context("when user is denied", () => {
      beforeEach(async () => {
        await instance.removePoolLevels(contr1Address);
      });

      it("remove user levels from pool", async () => {
        const levelsEra1 = await contributorPool.eraLevels(2, contr1Address);

        expect(levelsEra1).to.equal(0);
      });

      it("should not remove user levels from developer local level", async () => {
        const contributor = await instance.getContributor(contr1Address);

        expect(contributor.pool.level).to.equal(2);
      });

      it("remove all contributor levels from totalActiveLevels", async () => {
        const totalActiveLevels = await instance.totalActiveLevels();

        expect(totalActiveLevels).to.equal(1);
      });
    });
  });
});
