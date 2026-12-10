// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script, console2} from "forge-std/Script.sol";
import {TippingPoint} from "../src/TippingPoint.sol";

contract DeployTippingPoint is Script {
    /// @notice Official QDay Aevum Testnet (Chain 44005) tUSD8 stablecoin
    address public constant AEVUM_TUSD8 = 0x456569838f1d43009A91ebA4263147Afd7233483;

    function run() external returns (TippingPoint deployed) {
        address tusd8 = vm.envOr("TUSD8_ADDRESS", AEVUM_TUSD8);

        vm.startBroadcast();
        deployed = new TippingPoint(tusd8);
        vm.stopBroadcast();

        console2.log("========================================");
        console2.log("TippingPoint deployed!");
        console2.log("Chain ID:    ", block.chainid);
        console2.log("tUSD8:       ", tusd8);
        console2.log("TippingPoint:", address(deployed));
        console2.log("Explorer:     https://explorer-test.qday.info/address/", address(deployed));
        console2.log("========================================");
    }
}
