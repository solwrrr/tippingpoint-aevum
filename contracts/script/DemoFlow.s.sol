// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script, console2} from "forge-std/Script.sol";
import {TippingPoint} from "../src/TippingPoint.sol";
import {ITUSD8} from "../src/interfaces/ITUSD8.sol";

/// @notice Runs a live end-to-end campaign creation on QDay Aevum Testnet
///         so judges immediately see an active on-chain campaign.
contract DemoFlow is Script {
    function run() external {
        address tpAddr = vm.envAddress("TIPPINGPOINT_ADDRESS");
        TippingPoint tp = TippingPoint(tpAddr);
        ITUSD8 tusd8 = tp.tUSD8();

        uint256 goal = 3_000_000; // 3.00 tUSD8 (6 decimals)
        uint256 maxCap = 4_000_000; // 4.00 tUSD8 (33% over-subscription buffer)
        uint256 bond = tp.requiredBond(goal); // 0.15 tUSD8
        uint64 deadline = uint64(block.timestamp + 7 days);

        string memory meta = '{"title":"Shared Post-Quantum Audit & Dataset Pool","category":"Public Goods","description":"Zero-lockup assurance pool funding an open ML-DSA benchmark dataset for Aevum builders and AI agents."}';

        vm.startBroadcast();
        tusd8.approve(tpAddr, bond);
        uint256 campaignId = tp.createCampaign(msg.sender, goal, maxCap, deadline, meta);
        vm.stopBroadcast();

        console2.log("Created live demo campaign ID:", campaignId);
        console2.log("Goal (base units):", goal);
        console2.log("Refundable Bond locked:", bond);
    }
}
