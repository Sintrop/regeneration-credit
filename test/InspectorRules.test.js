const { communityRulesDeployed } = require("./shared/user_contract_deployed");
const { userTypes } = require("./shared/user_types");
const { regenerationCreditDeployed } = require("./shared/regeneration_credit_deployed");
const { advanceBlock } = require("./shared/advance_block");
const { expect } = require("chai");
const { ethers } = require("hardhat");

describe("InspectorRules", () => {
  let instance;
  let communityRules;
  let owner, inspe1Address, inspe2Address;

  const addInspector = async (name, from) => {
    await instance.connect(from).addInspector(name, "photoURL");
  };

  const addInvitation = async (inviter, invited, userType, from) => {
    await communityRules.connect(from).addInvitation(inviter, invited, userType);
  };

  const args = {
    totalTokens: "230000000000000000000000000",
    halving: 12,
    blocksPerEra: 26,
  };

  beforeEach(async () => {
    [owner, inspe1Address, inspe2Address] = await ethers.getSigners();

    regenerationCredit = await regenerationCreditDeployed();
    communityRules = await communityRulesDeployed();
    const maxPenalties = 2;

    const inspectorPoolFactory = await ethers.getContractFactory("InspectorPool");
    inspectorPool = await inspectorPoolFactory.deploy(regenerationCredit.target, args.halving, args.blocksPerEra, 0);

    const instanceFactory = await ethers.getContractFactory("InspectorRules");
    instance = await instanceFactory.deploy(communityRules.target, inspectorPool.target, maxPenalties);

    await communityRules.setContractCall(owner, owner, ethers.ZeroAddress);
    await instance.setContractCall(owner, owner);

    await inspectorPool.newAllowedCaller(instance.target);
    await regenerationCredit.addContractPool(inspectorPool.target, args.totalTokens);
    await communityRules.newAllowedCaller(instance.target);
    await communityRules.newAllowedCaller(owner);
    await instance.newAllowedCaller(owner);
    await inspectorPool.setContractCall(instance);

    await addInvitation(owner, inspe1Address, userTypes.Inspector, owner);
    await addInvitation(owner, inspe2Address, userTypes.Inspector, owner);
  });

  context("when access inspector fields", () => {
    it("should have fields", async () => {
      await addInspector("Inspector A", inspe1Address);
      const inspector = await instance.getInspector(inspe1Address);

      expect(inspector.id).to.equal("1");
      expect(inspector.inspectorWallet).to.equal(inspe1Address.address);
      expect(inspector.name).to.equal("Inspector A");
      expect(inspector.proofPhoto).to.equal("photoURL");
      expect(inspector.totalInspections).to.equal("0");
      expect(inspector.giveUps).to.equal("0");
      expect(inspector.lastAcceptedAt).to.equal("0");
      expect(inspector.lastInspection).to.equal("0");
      expect(inspector.lastRealizedAt).to.equal("0");
    });
  });

  context("when will create new inspector (.addInspector)", () => {
    context("when is allowed", () => {
      context("when inspector exists", () => {
        it("should return error", async () => {
          await addInspector("Inspector A", inspe1Address);
          await expect(addInspector("Inspector A", inspe1Address)).to.be.revertedWith("User already exists");
        });
      });

      context("when inspector don't exist", () => {
        it("should create inspector", async () => {
          await addInspector("Inspector A", inspe1Address);
          await addInspector("Inspector B", inspe2Address);
          const inspector = await instance.getInspector(inspe1Address);

          expect(inspector.inspectorWallet).to.equal(inspe1Address.address);
        });

        it("should be created with totalInspections equal zero", async () => {
          await addInspector("Inspector A", inspe1Address);

          const inspector = await instance.getInspector(inspe1Address);

          expect(inspector.totalInspections).to.equal(0);
        });

        it("should be created with giveUps equal zero", async () => {
          await addInspector("Inspector A", inspe1Address);

          const inspector = await instance.getInspector(inspe1Address);

          expect(inspector.giveUps).to.equal(0);
        });

        it("should increment inspectorsCount after create inspector", async () => {
          await addInspector("Inspector A", inspe1Address);
          await addInspector("Inspector B", inspe2Address);
          const inspectorsCount = await communityRules.userTypesCount(userTypes.Inspector);

          expect(inspectorsCount).to.equal(2);
        });

        it("should add created inspector in userType contract as a INSPECTOR", async () => {
          await addInspector("Inspector A", inspe1Address);

          const userType = await communityRules.getUser(inspe1Address);
          const INSPECTOR = 2;

          expect(userType).to.equal(INSPECTOR);
        });
      });
    });
  });

  context("when will get inspector (.getInspector)", () => {
    it("should return a inspector", async () => {
      await addInspector("Inspector A", inspe1Address);

      const inspector = await instance.getInspector(inspe1Address);

      expect(inspector.inspectorWallet).to.equal(inspe1Address.address);
    });
  });

  describe("#afterRealizeInspection", () => {
    context("with allowed caller", () => {
      context("when score is set to zero", () => {
        beforeEach(async () => {
          await addInspector("Inspector A", inspe1Address);
          await instance.setContractCall(owner, owner);
          await instance.afterAcceptInspection(inspe1Address, 1);
          await instance.afterRealizeInspection(inspe1Address, 0, 1);
        });

        it("should not increment inspector inspection count", async () => {
          const inspector = await instance.getInspector(inspe1Address);

          expect(inspector.totalInspections).to.equal(0);
        });

        it("should record the realization block", async () => {
          const inspector = await instance.getInspector(inspe1Address);
          const blockNumber = await ethers.provider.getBlockNumber();

          expect(inspector.lastRealizedAt).to.equal(blockNumber);
        });

        it("should apply the delay to accept the next inspection", async () => {
          expect(await instance.canAcceptInspection(inspe1Address)).to.equal(false);

          await advanceBlock(Number(await instance.BLOCKS_TO_ACCEPT()) + 1);

          expect(await instance.canAcceptInspection(inspe1Address)).to.equal(true);
        });
      });

      describe(".decreaseGiveUps", () => {
        beforeEach(async () => {
          await addInspector("Inspector A", inspe1Address);

          await instance.setContractCall(owner, owner);

          await instance.afterAcceptInspection(inspe1Address, 1);
          await instance.afterAcceptInspection(inspe1Address, 1);
          await instance.afterRealizeInspection(inspe1Address, 1, 1);
        });

        context("must decreaseGiveUps", () => {
          it("should increment", async () => {
            const inspector = await instance.getInspector(inspe1Address);

            expect(inspector.giveUps).to.equal(1);
          });
        });
      });

      describe(".incrementInspections", () => {
        beforeEach(async () => {
          await addInspector("Inspector A", inspe1Address);
          await instance.setContractCall(owner, owner);
          await instance.afterAcceptInspection(inspe1Address, 1);
          await instance.afterRealizeInspection(inspe1Address, 1, 1);
        });

        context("when do not reached minimum inspections", () => {
          it("should increment", async () => {
            const inspector = await instance.getInspector(inspe1Address);

            expect(inspector.totalInspections).to.equal(1);
          });

          it("should do not add level to pool", async () => {
            const eraLevels = await inspectorPool.eraLevels(1, inspe1Address);

            expect(eraLevels).to.equal(0);
          });

          context("when reached minimum inspections", () => {
            beforeEach(async () => {
              await instance.afterAcceptInspection(inspe1Address, 1);
              await instance.afterAcceptInspection(inspe1Address, 1);

              await instance.afterRealizeInspection(inspe1Address, 1, 1);
              await instance.afterRealizeInspection(inspe1Address, 1, 1);
            });

            it("should add 1 level to pool", async () => {
              const eraLevels = await inspectorPool.eraLevels(1, inspe1Address);

              expect(eraLevels).to.equal(1);
            });

            it("should increment", async () => {
              const inspector = await instance.getInspector(inspe1Address);

              expect(inspector.totalInspections).to.equal(3);
            });
          });
        });
      });
    });

    context("without allowed caller", async () => {
      it("should return error when", async () => {
        await addInspector("Inspector A", inspe1Address);
        await expect(instance.connect(inspe1Address).afterRealizeInspection(inspe1Address, 1, 1)).to.be.revertedWith(
          "Not allowed caller"
        );
      });
    });
  });

  describe("#afterAcceptInspection", () => {
    context("with allowed caller", () => {
      describe(".incrementGiveUps", () => {
        beforeEach(async () => {
          await addInspector("Inspector A", inspe1Address);
          await instance.setContractCall(owner, owner);
          await instance.afterAcceptInspection(inspe1Address, 1);
          await instance.afterAcceptInspection(inspe1Address, 1);
        });

        context("must decreaseGiveUps", () => {
          it("should increment", async () => {
            const inspector = await instance.getInspector(inspe1Address);

            expect(inspector.giveUps).to.equal(2);
          });
        });
      });

      describe(".markLastInspection", () => {
        beforeEach(async () => {
          await addInspector("Inspector A", inspe1Address);
          await instance.setContractCall(owner, owner);
          await instance.afterAcceptInspection(inspe1Address, 100);
        });

        it("must set lastAcceptedAt", async () => {
          const inspector = await instance.getInspector(inspe1Address);

          expect(inspector.lastAcceptedAt).to.above(1);
        });

        it("must set lastInspection", async () => {
          const inspector = await instance.getInspector(inspe1Address);

          expect(inspector.lastInspection).to.equal(100);
        });
      });
    });

    context("without allowed caller", async () => {
      it("should return error when", async () => {
        await addInspector("Inspector A", inspe1Address);
        await expect(instance.connect(inspe1Address).afterAcceptInspection(inspe1Address, 1)).to.be.revertedWith(
          "Not allowed caller"
        );
      });
    });
  });

  describe("#withdraw", () => {
    context("when is a inspector", () => {
      beforeEach(async () => {
        await addInspector("Inspector A", inspe1Address);

        await instance.afterAcceptInspection(inspe1Address, 1);
        await instance.afterAcceptInspection(inspe1Address, 1);

        await instance.afterRealizeInspection(inspe1Address, 1, 1);
        await instance.afterRealizeInspection(inspe1Address, 1, 1);
      });

      context("when have less then 3 inspections", () => {
        it("should return error", async () => {
          await expect(instance.connect(inspe1Address).withdraw()).to.be.revertedWith("Minimum inspections");
        });
      });

      context("when inspector is in era 1 and current era is 1", () => {
        it("should return error", async () => {
          await instance.afterAcceptInspection(inspe1Address, 1);
          await instance.afterRealizeInspection(inspe1Address, 1, 1);

          await expect(instance.connect(inspe1Address).withdraw()).to.be.revertedWith(
            "Not eligible to withdraw for this era"
          );
        });
      });

      context("when inspector is in era 1 and current era is 2", () => {
        context("with one inspection", () => {
          beforeEach(async () => {
            await instance.afterAcceptInspection(inspe1Address, 1);
            await instance.afterRealizeInspection(inspe1Address, 1, 1);

            await advanceBlock(args.blocksPerEra);

            await instance.connect(inspe1Address).withdraw();
          });

          it("withdraw 9583333333333333333333333n tokens", async () => {
            const balanceOf = await regenerationCredit.balanceOf(inspe1Address);
            const expectedBalance = 9583333333333333333333333n;

            expect(balanceOf).to.equal(expectedBalance);
          });
        });

        context("with two inspection", () => {
          beforeEach(async () => {
            await addInspector("Inspector B", inspe2Address);
            await instance.afterAcceptInspection(inspe1Address, 1);
            await instance.afterRealizeInspection(inspe1Address, 1, 1);

            await instance.afterAcceptInspection(inspe2Address, 1);
            await instance.afterAcceptInspection(inspe2Address, 1);
            await instance.afterAcceptInspection(inspe2Address, 1);

            await instance.afterRealizeInspection(inspe2Address, 1, 1);
            await instance.afterRealizeInspection(inspe2Address, 1, 1);
            await instance.afterRealizeInspection(inspe2Address, 1, 2);

            await advanceBlock(args.blocksPerEra);

            await instance.connect(inspe1Address).withdraw();
          });

          it("withdraw 4791666666666666666666666n tokens", async () => {
            const balanceOf = await regenerationCredit.balanceOf(inspe1Address);
            const expectedBalance = 4791666666666666666666666n;

            expect(balanceOf).to.equal(expectedBalance);
          });
        });
      });
    });

    context("when is not a inspector", () => {
      it("should return error", async () => {
        await expect(instance.connect(inspe1Address).withdraw()).to.be.revertedWith("Pool only to inspectors");
      });
    });
  });

  describe("#addPenalty", () => {
    beforeEach(async () => {
      await addInspector("Inspector A", inspe1Address);
    });

    context("with allowed caller", () => {
      it("add penalty with success", async () => {
        await instance.setContractCall(owner, owner);
        await instance.addPenalty(inspe1Address, 1);

        const totalPenalties = await instance.totalPenalties(inspe1Address);

        expect(totalPenalties).to.equal(1);
      });
    });

    context("without allowed caller", () => {
      it("return erro message", async () => {
        await expect(instance.connect(inspe2Address).addPenalty(inspe1Address, 1)).to.be.revertedWith(
          "Not allowed caller"
        );
      });
    });
  });

  describe("#totalPenalties", () => {
    beforeEach(async () => {
      await addInspector("Inspector A", inspe1Address);
      await instance.setContractCall(owner, owner);
      await instance.addPenalty(inspe1Address, 1);
    });

    it("return penalties", async () => {
      const totalPenalties = await instance.totalPenalties(inspe1Address);

      expect(totalPenalties).to.equal(1);
    });
  });
});
