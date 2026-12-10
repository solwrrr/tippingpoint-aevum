// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {TippingPoint} from "../src/TippingPoint.sol";
import {MockTUSD8} from "../src/mocks/MockTUSD8.sol";

contract TippingPointTest is Test {
    MockTUSD8 public tusd8;
    TippingPoint public tp;

    uint256 internal creatorPk = 0xA11CE;
    uint256 internal backer1Pk = 0xB0B1;
    uint256 internal backer2Pk = 0xB0B2;
    uint256 internal backer3Pk = 0xB0B3;
    uint256 internal agentPk = 0xA6E17;

    address internal creator;
    address internal beneficiary = address(0xBEEF);
    address internal backer1;
    address internal backer2;
    address internal backer3;
    address internal agent;
    address internal relayer = address(0xCAFE);

    uint256 internal constant ONE_USD = 1_000_000; // 6 decimals

    function setUp() public {
        creator = vm.addr(creatorPk);
        backer1 = vm.addr(backer1Pk);
        backer2 = vm.addr(backer2Pk);
        backer3 = vm.addr(backer3Pk);
        agent = vm.addr(agentPk);

        tusd8 = new MockTUSD8();
        tp = new TippingPoint(address(tusd8));

        // Fund wallets with tUSD8 (notice: backers have 0 native gas ETH/tQDAY!)
        tusd8.mint(creator, 10 * ONE_USD);
        tusd8.mint(backer1, 5 * ONE_USD);
        tusd8.mint(backer2, 5 * ONE_USD);
        tusd8.mint(backer3, 5 * ONE_USD);
        tusd8.mint(agent, 5 * ONE_USD);
    }

    // -------------------------------------------------------------------------
    // Helpers
    // -------------------------------------------------------------------------

    function _createDefaultCampaign() internal returns (uint256 campaignId, uint64 deadline) {
        deadline = uint64(block.timestamp + 3 days);
        uint256 goal = 3 * ONE_USD;
        uint256 maxCap = 4 * ONE_USD;
        uint256 bond = tp.requiredBond(goal); // 0.15 tUSD8

        vm.startPrank(creator);
        tusd8.approve(address(tp), bond);
        campaignId = tp.createCampaign(beneficiary, goal, maxCap, deadline, "ipfs://demo-campaign");
        vm.stopPrank();
    }

    function _signPledge(
        uint256 signerPk,
        uint256 campaignId,
        uint256 amount,
        uint256 validAfter,
        uint256 validBefore
    ) internal view returns (TippingPoint.PledgeAuth memory auth) {
        address backer = vm.addr(signerPk);
        bytes32 nonce = tp.pledgeNonce(campaignId, backer, amount);

        bytes32 structHash = keccak256(
            abi.encode(
                tusd8.RECEIVE_WITH_AUTHORIZATION_TYPEHASH(),
                backer,
                address(tp),
                amount,
                validAfter,
                validBefore,
                nonce
            )
        );
        bytes32 digest = keccak256(abi.encodePacked("\x19\x01", tusd8.DOMAIN_SEPARATOR(), structHash));
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(signerPk, digest);

        auth = TippingPoint.PledgeAuth({
            backer: backer,
            amount: amount,
            validAfter: validAfter,
            validBefore: validBefore,
            v: v,
            r: r,
            s: s
        });
    }

    function _signCancel(
        uint256 signerPk,
        bytes32 nonce
    ) internal view returns (uint8 v, bytes32 r, bytes32 s) {
        address authorizer = vm.addr(signerPk);
        bytes32 structHash = keccak256(
            abi.encode(tusd8.CANCEL_AUTHORIZATION_TYPEHASH(), authorizer, nonce)
        );
        bytes32 digest = keccak256(abi.encodePacked("\x19\x01", tusd8.DOMAIN_SEPARATOR(), structHash));
        (v, r, s) = vm.sign(signerPk, digest);
    }

    // -------------------------------------------------------------------------
    // Core Tests
    // -------------------------------------------------------------------------

    function test_ZeroLockupAndAtomicSettlement() public {
        (uint256 id, uint64 deadline) = _createDefaultCampaign();

        // Backer1 + Backer2 + Agent sign off-chain pledges (0 gas, 0 funds moved)
        TippingPoint.PledgeAuth[] memory pledges = new TippingPoint.PledgeAuth[](3);
        pledges[0] = _signPledge(backer1Pk, id, 1_500_000, 0, deadline + 1 hours);
        pledges[1] = _signPledge(backer2Pk, id, 1_000_000, 0, deadline + 1 hours);
        pledges[2] = _signPledge(agentPk, id, 1_000_000, 0, deadline + 1 hours);

        // Verify ZERO lockup before execution: all backers still hold 100% of their tUSD8
        assertEq(tusd8.balanceOf(backer1), 5 * ONE_USD);
        assertEq(tusd8.balanceOf(backer2), 5 * ONE_USD);
        assertEq(tusd8.balanceOf(agent), 5 * ONE_USD);
        assertEq(tusd8.balanceOf(address(tp)), 150_000); // only creator's 5% bond

        // Permissionless relayer executes settlement
        vm.prank(relayer);
        (uint256 totalSettled, uint32 settledCount, uint32 skippedCount) = tp.executeCampaign(id, pledges);

        assertEq(totalSettled, 3_500_000);
        assertEq(settledCount, 3);
        assertEq(skippedCount, 0);

        // Beneficiary received full settled amount; creator got bond refunded automatically
        assertEq(tusd8.balanceOf(beneficiary), 3_500_000);
        assertEq(tusd8.balanceOf(creator), 10 * ONE_USD);
        assertEq(tusd8.balanceOf(address(tp)), 0);
    }

    function test_FlakeAndRevokedPledgesAreSkippedWithoutBrickingSettlement() public {
        (uint256 id, uint64 deadline) = _createDefaultCampaign();

        TippingPoint.PledgeAuth[] memory pledges = new TippingPoint.PledgeAuth[](4);
        pledges[0] = _signPledge(backer1Pk, id, 1_500_000, 0, deadline + 1 hours);
        pledges[1] = _signPledge(backer2Pk, id, 1_500_000, 0, deadline + 1 hours); // Will flake (drain wallet)
        pledges[2] = _signPledge(backer3Pk, id, 1_000_000, 0, deadline + 1 hours); // Will revoke on-chain
        pledges[3] = _signPledge(agentPk, id, 1_500_000, 0, deadline + 1 hours);   // Over-subscription buffer

        // Backer2 drains wallet before settlement (flake!)
        vm.prank(backer2);
        tusd8.transfer(address(0xDEAD), 4_900_000);

        // Backer3 revokes pledge on-chain via EIP-3009 cancelAuthorization
        bytes32 nonce3 = tp.pledgeNonce(id, backer3, 1_000_000);
        (uint8 v3, bytes32 r3, bytes32 s3) = _signCancel(backer3Pk, nonce3);
        tusd8.cancelAuthorization(backer3, nonce3, v3, r3, s3);

        // Check live solvency helper accurately flags Backer2 and Backer3
        TippingPoint.PledgeCheckInput[] memory checks = new TippingPoint.PledgeCheckInput[](4);
        checks[0] = TippingPoint.PledgeCheckInput(backer1, 1_500_000);
        checks[1] = TippingPoint.PledgeCheckInput(backer2, 1_500_000);
        checks[2] = TippingPoint.PledgeCheckInput(backer3, 1_000_000);
        checks[3] = TippingPoint.PledgeCheckInput(agent, 1_500_000);

        TippingPoint.PledgeCheckResult[] memory res = tp.checkPledges(id, checks);
        assertTrue(res[0].isSolvent);
        assertFalse(res[1].isSolvent); // Flake detected!
        assertFalse(res[2].isSolvent); // Revoked detected!
        assertTrue(res[2].nonceUsedOrRevoked);
        assertTrue(res[3].isSolvent);

        // Execute: Backer2 & Backer3 are skipped; Backer1 + Agent clear the 3.00 tUSD8 goal!
        vm.prank(relayer);
        (uint256 totalSettled, uint32 settledCount, uint32 skippedCount) = tp.executeCampaign(id, pledges);

        assertEq(totalSettled, 3_000_000);
        assertEq(settledCount, 2);
        assertEq(skippedCount, 2);
        assertEq(tusd8.balanceOf(beneficiary), 3_000_000);
        assertEq(tusd8.balanceOf(backer3), 5 * ONE_USD); // untouched!
    }

    function test_AtomicRevertWhenGoalNotMetLeavesBackersAndNoncesUntouched() public {
        (uint256 id, uint64 deadline) = _createDefaultCampaign();

        // Only 2.50 tUSD8 pledged against 3.00 tUSD8 goal
        TippingPoint.PledgeAuth[] memory pledges = new TippingPoint.PledgeAuth[](2);
        pledges[0] = _signPledge(backer1Pk, id, 1_500_000, 0, deadline + 1 hours);
        pledges[1] = _signPledge(backer2Pk, id, 1_000_000, 0, deadline + 1 hours);

        vm.prank(relayer);
        vm.expectRevert(abi.encodeWithSelector(TippingPoint.GoalNotMet.selector, 2_500_000, 3_000_000));
        tp.executeCampaign(id, pledges);

        // Verify atomic rollback: balances and EIP-3009 nonces are 100% untouched
        assertEq(tusd8.balanceOf(backer1), 5 * ONE_USD);
        assertEq(tusd8.balanceOf(backer2), 5 * ONE_USD);
        assertFalse(tusd8.authorizationState(backer1, tp.pledgeNonce(id, backer1, 1_500_000)));
        assertEq(uint8(tp.getCampaign(id).status), uint8(TippingPoint.Status.Open));
    }

    function test_DuplicatePledgeCannotInflateGoal() public {
        (uint256 id, uint64 deadline) = _createDefaultCampaign();

        TippingPoint.PledgeAuth memory p1 = _signPledge(backer1Pk, id, 2_000_000, 0, deadline + 1 hours);
        TippingPoint.PledgeAuth[] memory dupes = new TippingPoint.PledgeAuth[](2);
        dupes[0] = p1;
        dupes[1] = p1; // Attacker submits same valid signature twice

        vm.prank(relayer);
        vm.expectRevert(abi.encodeWithSelector(TippingPoint.GoalNotMet.selector, 2_000_000, 3_000_000));
        tp.executeCampaign(id, dupes);
    }

    function test_CrossCampaignReplayBlockedByDeterministicNonce() public {
        (uint256 id1, uint64 deadline1) = _createDefaultCampaign();
        (uint256 id2, ) = _createDefaultCampaign();

        // Sign pledge strictly for Campaign 1
        TippingPoint.PledgeAuth[] memory pledges = new TippingPoint.PledgeAuth[](1);
        pledges[0] = _signPledge(backer1Pk, id1, 3_000_000, 0, deadline1 + 1 hours);

        // Attempting to submit Campaign 1's signature into Campaign 2 fails (nonce mismatch -> skipped -> GoalNotMet)
        vm.prank(relayer);
        vm.expectRevert(abi.encodeWithSelector(TippingPoint.GoalNotMet.selector, 0, 3_000_000));
        tp.executeCampaign(id2, pledges);
    }

    function test_MaxCapRespected() public {
        (uint256 id, uint64 deadline) = _createDefaultCampaign(); // goal 3, maxCap 4

        TippingPoint.PledgeAuth[] memory pledges = new TippingPoint.PledgeAuth[](3);
        pledges[0] = _signPledge(backer1Pk, id, 2_500_000, 0, deadline + 1 hours);
        pledges[1] = _signPledge(backer2Pk, id, 2_000_000, 0, deadline + 1 hours); // Would exceed maxCap 4.0 -> skipped
        pledges[2] = _signPledge(backer3Pk, id, 1_500_000, 0, deadline + 1 hours); // Fits exactly (2.5 + 1.5 = 4.0)

        vm.prank(relayer);
        (uint256 totalSettled, uint32 settledCount, uint32 skippedCount) = tp.executeCampaign(id, pledges);

        assertEq(totalSettled, 4_000_000);
        assertEq(settledCount, 2);
        assertEq(skippedCount, 1);
        assertEq(tusd8.balanceOf(backer2), 5 * ONE_USD); // untouched!
    }

    function test_CreatorCanReclaimExpiredBond() public {
        (uint256 id, uint64 deadline) = _createDefaultCampaign();

        // Cannot reclaim before deadline
        vm.prank(creator);
        vm.expectRevert(TippingPoint.CampaignStillActive.selector);
        tp.reclaimExpiredBond(id);

        // Warp past deadline
        vm.warp(deadline + 1);
        vm.prank(creator);
        tp.reclaimExpiredBond(id);

        assertEq(tusd8.balanceOf(creator), 10 * ONE_USD);
        assertEq(uint8(tp.getCampaign(id).status), uint8(TippingPoint.Status.Cancelled));
    }

    function test_GaslessCampaignCreationWithAuthorization() public {
        uint64 deadline = uint64(block.timestamp + 2 days);
        uint256 goal = 2 * ONE_USD;
        uint256 bond = tp.requiredBond(goal); // 0.10 tUSD8
        bytes32 nonce = tp.bondNonce(creator, beneficiary, goal, deadline);

        bytes32 structHash = keccak256(
            abi.encode(
                tusd8.RECEIVE_WITH_AUTHORIZATION_TYPEHASH(),
                creator,
                address(tp),
                bond,
                0,
                deadline,
                nonce
            )
        );
        bytes32 digest = keccak256(abi.encodePacked("\x19\x01", tusd8.DOMAIN_SEPARATOR(), structHash));
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(creatorPk, digest);

        // Relayer pays gas; creator needed 0 tQDAY
        vm.prank(relayer);
        uint256 id = tp.createCampaignWithAuthorization(
            creator,
            beneficiary,
            goal,
            0,
            deadline,
            "ipfs://gasless-launch",
            0,
            deadline,
            v,
            r,
            s
        );

        assertEq(id, 1);
        assertEq(tusd8.balanceOf(address(tp)), bond);
    }

    function testFuzz_AtomicGoalInvariant(uint96 pledgeA, uint96 pledgeB) public {
        pledgeA = uint96(bound(pledgeA, 1, 4 * ONE_USD));
        pledgeB = uint96(bound(pledgeB, 1, 4 * ONE_USD));

        (uint256 id, uint64 deadline) = _createDefaultCampaign(); // goal = 3 USD, maxCap = 4 USD

        TippingPoint.PledgeAuth[] memory pledges = new TippingPoint.PledgeAuth[](2);
        pledges[0] = _signPledge(backer1Pk, id, pledgeA, 0, deadline + 1 hours);
        pledges[1] = _signPledge(backer2Pk, id, pledgeB, 0, deadline + 1 hours);

        uint256 expectedCollected = pledgeA;
        if (pledgeA + pledgeB <= 4 * ONE_USD) {
            expectedCollected += pledgeB;
        }

        vm.prank(relayer);
        if (expectedCollected < 3 * ONE_USD) {
            vm.expectRevert(abi.encodeWithSelector(TippingPoint.GoalNotMet.selector, expectedCollected, 3 * ONE_USD));
            tp.executeCampaign(id, pledges);
            assertEq(tusd8.balanceOf(beneficiary), 0);
        } else {
            (uint256 settled, , ) = tp.executeCampaign(id, pledges);
            assertEq(settled, expectedCollected);
            assertEq(tusd8.balanceOf(beneficiary), expectedCollected);
            assertEq(tusd8.balanceOf(address(tp)), 0);
        }
    }
}
