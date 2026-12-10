// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {TippingPoint} from "../src/TippingPoint.sol";
import {ITUSD8} from "../src/interfaces/ITUSD8.sol";

/// @notice Fork test against the REAL tUSD8 contract on QDay Aevum Testnet (Chain 44005).
///         Run via: forge test --match-path test/AevumFork.t.sol --fork-url https://rpc-test.qday.info -vvv
contract AevumForkTest is Test {
    address public constant REAL_TUSD8 = 0x456569838f1d43009A91ebA4263147Afd7233483;
    bytes32 public constant RECEIVE_TYPEHASH = keccak256(
        "ReceiveWithAuthorization(address from,address to,uint256 value,uint256 validAfter,uint256 validBefore,bytes32 nonce)"
    );

    ITUSD8 public tusd8;
    TippingPoint public tp;

    uint256 internal creatorPk = 0x1111;
    uint256 internal backer1Pk = 0x2222;
    uint256 internal backer2Pk = 0x3333;

    function setUp() public {
        // Only run when forked to Aevum (chain 44005)
        if (block.chainid != 44005) {
            return;
        }
        tusd8 = ITUSD8(REAL_TUSD8);
        tp = new TippingPoint(REAL_TUSD8);

        deal(REAL_TUSD8, vm.addr(creatorPk), 10_000_000);
        deal(REAL_TUSD8, vm.addr(backer1Pk), 10_000_000);
        deal(REAL_TUSD8, vm.addr(backer2Pk), 10_000_000);
    }

    function test_RealAevumTUSD8EndToEnd() public {
        if (block.chainid != 44005) {
            return;
        }

        assertEq(tusd8.decimals(), 6);

        address creator = vm.addr(creatorPk);
        address beneficiary = address(0x9999);
        uint256 goal = 3_000_000;
        uint64 deadline = uint64(block.timestamp + 1 days);
        uint256 bond = tp.requiredBond(goal);

        vm.startPrank(creator);
        tusd8.approve(address(tp), bond);
        uint256 id = tp.createCampaign(beneficiary, goal, 5_000_000, deadline, "ipfs://aevum-fork-test");
        vm.stopPrank();

        TippingPoint.PledgeAuth[] memory pledges = new TippingPoint.PledgeAuth[](2);
        pledges[0] = _signReal(backer1Pk, id, 1_500_000, 0, deadline + 1 hours);
        pledges[1] = _signReal(backer2Pk, id, 1_500_000, 0, deadline + 1 hours);

        (uint256 totalSettled, uint32 settledCount, ) = tp.executeCampaign(id, pledges);
        assertEq(totalSettled, 3_000_000);
        assertEq(settledCount, 2);
        assertEq(tusd8.balanceOf(beneficiary), 3_000_000);
        assertEq(tusd8.balanceOf(creator), 10_000_000);
    }

    function _signReal(
        uint256 pk,
        uint256 campaignId,
        uint256 amount,
        uint256 validAfter,
        uint256 validBefore
    ) internal view returns (TippingPoint.PledgeAuth memory) {
        address backer = vm.addr(pk);
        bytes32 nonce = tp.pledgeNonce(campaignId, backer, amount);
        bytes32 structHash = keccak256(
            abi.encode(RECEIVE_TYPEHASH, backer, address(tp), amount, validAfter, validBefore, nonce)
        );
        bytes32 digest = keccak256(abi.encodePacked("\x19\x01", tusd8.DOMAIN_SEPARATOR(), structHash));
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(pk, digest);
        return TippingPoint.PledgeAuth(backer, amount, validAfter, validBefore, v, r, s);
    }
}
