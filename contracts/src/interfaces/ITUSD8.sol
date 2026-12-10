// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title ITUSD8
/// @notice Minimal ERC-20 + EIP-3009 interface matching QDay Aevum's tUSD8 stablecoin
///         (0x456569838f1d43009A91ebA4263147Afd7233483, 6 decimals, EIP-712 domain name="tUSD8" version="2").
interface ITUSD8 {
    function name() external view returns (string memory);
    function symbol() external view returns (string memory);
    function decimals() external view returns (uint8);
    function balanceOf(address account) external view returns (uint256);
    function allowance(address owner, address spender) external view returns (uint256);
    function approve(address spender, uint256 amount) external returns (bool);
    function transfer(address to, uint256 amount) external returns (bool);
    function transferFrom(address from, address to, uint256 amount) external returns (bool);

    /// @notice EIP-712 domain separator
    function DOMAIN_SEPARATOR() external view returns (bytes32);

    /// @notice Returns true if an EIP-3009 authorization nonce has been used or cancelled
    function authorizationState(address authorizer, bytes32 nonce) external view returns (bool);

    /// @notice EIP-3009 receiveWithAuthorization — requires `to == msg.sender` (front-running immune)
    function receiveWithAuthorization(
        address from,
        address to,
        uint256 value,
        uint256 validAfter,
        uint256 validBefore,
        bytes32 nonce,
        uint8 v,
        bytes32 r,
        bytes32 s
    ) external;

    /// @notice EIP-3009 cancelAuthorization — allows an authorizer to revoke an unused pledge
    function cancelAuthorization(
        address authorizer,
        bytes32 nonce,
        uint8 v,
        bytes32 r,
        bytes32 s
    ) external;
}
