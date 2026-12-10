// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ITUSD8} from "./interfaces/ITUSD8.sol";

/// @title TippingPoint
/// @author TippingPoint Contributors (Aevum Builder Challenge #1)
/// @notice Zero-lockup conditional crowdfunding & group-buying on QDay Aevum using EIP-3009.
///         Backers keep 100% of their tUSD8 in their own wallets while a campaign is open.
///         When solvent signed pledges cross the campaign goal, anyone can trigger atomic settlement.
///         Insolvent or revoked pledges are safely skipped; if total collected < goal, the entire tx reverts.
contract TippingPoint {
    // -------------------------------------------------------------------------
    // Types
    // -------------------------------------------------------------------------

    enum Status {
        Open,
        Executed,
        Cancelled
    }

    struct Campaign {
        address creator;
        address beneficiary;
        uint256 goal;
        uint256 maxCap; // 0 = no upper cap
        uint256 bondAmount;
        uint64 createdAt;
        uint64 deadline;
        Status status;
        bool bondRefunded;
        uint256 totalSettled;
        uint32 settledCount;
        string metadataURI;
    }

    struct PledgeAuth {
        address backer;
        uint256 amount;
        uint256 validAfter;
        uint256 validBefore;
        uint8 v;
        bytes32 r;
        bytes32 s;
    }

    struct PledgeCheckInput {
        address backer;
        uint256 amount;
    }

    struct PledgeCheckResult {
        uint256 currentBalance;
        bool nonceUsedOrRevoked;
        bool isSolvent;
    }

    // -------------------------------------------------------------------------
    // Constants & Immutables
    // -------------------------------------------------------------------------

    /// @notice 5% refundable creator anti-spam bond (in basis points)
    uint256 public constant BOND_BPS = 500;
    uint256 public constant BPS_DENOMINATOR = 10_000;

    /// @notice Domain tag for deterministic pledge nonces
    string public constant NONCE_DOMAIN = "TippingPoint:Pledge:v1";

    /// @notice Pinned QDay Aevum tUSD8 stablecoin contract
    ITUSD8 public immutable tUSD8;

    // -------------------------------------------------------------------------
    // State
    // -------------------------------------------------------------------------

    uint256 public nextCampaignId = 1;
    mapping(uint256 => Campaign) private _campaigns;

    // Simple reentrancy guard (avoids external library dependency overhead)
    uint256 private _locked = 1;

    // -------------------------------------------------------------------------
    // Events
    // -------------------------------------------------------------------------

    event CampaignCreated(
        uint256 indexed campaignId,
        address indexed creator,
        address indexed beneficiary,
        uint256 goal,
        uint256 maxCap,
        uint256 bondAmount,
        uint64 deadline,
        string metadataURI
    );

    event PledgeSettled(
        uint256 indexed campaignId,
        address indexed backer,
        uint256 amount,
        bytes32 indexed nonce
    );

    event PledgeSkipped(
        uint256 indexed campaignId,
        address indexed backer,
        uint256 amount,
        bytes32 indexed nonce
    );

    event CampaignExecuted(
        uint256 indexed campaignId,
        address indexed executor,
        uint256 totalSettled,
        uint32 settledCount,
        uint32 skippedCount
    );

    event CampaignCancelled(uint256 indexed campaignId, address indexed creator);
    event BondRefunded(uint256 indexed campaignId, address indexed creator, uint256 amount);

    // -------------------------------------------------------------------------
    // Custom Errors
    // -------------------------------------------------------------------------

    error Reentrancy();
    error InvalidAddress();
    error InvalidGoal();
    error InvalidMaxCap();
    error InvalidDeadline();
    error CampaignNotFound();
    error CampaignNotOpen();
    error CampaignExpired();
    error CampaignStillActive();
    error UnauthorizedCreator();
    error BondAlreadyRefunded();
    error EmptyPledges();
    error GoalNotMet(uint256 collected, uint256 goal);
    error TransferFailed();

    // -------------------------------------------------------------------------
    // Modifiers
    // -------------------------------------------------------------------------

    modifier nonReentrant() {
        if (_locked != 1) revert Reentrancy();
        _locked = 2;
        _;
        _locked = 1;
    }

    // -------------------------------------------------------------------------
    // Constructor
    // -------------------------------------------------------------------------

    constructor(address _tUSD8) {
        if (_tUSD8 == address(0)) revert InvalidAddress();
        tUSD8 = ITUSD8(_tUSD8);
    }

    // -------------------------------------------------------------------------
    // Core Helpers
    // -------------------------------------------------------------------------

    /// @notice Required refundable creator anti-spam bond for a given campaign goal (5% of goal).
    function requiredBond(uint256 goal) public pure returns (uint256) {
        return (goal * BOND_BPS) / BPS_DENOMINATOR;
    }

    /// @notice Deterministic EIP-3009 nonce binding a pledge strictly to chain, contract, campaign, backer, and amount.
    function pledgeNonce(
        uint256 campaignId,
        address backer,
        uint256 amount
    ) public view returns (bytes32) {
        return keccak256(
            abi.encodePacked(
                NONCE_DOMAIN,
                block.chainid,
                address(this),
                campaignId,
                backer,
                amount
            )
        );
    }

    /// @notice Deterministic EIP-3009 nonce for gasless creator bond posting.
    function bondNonce(
        address creator,
        address beneficiary,
        uint256 goal,
        uint64 deadline
    ) public view returns (bytes32) {
        return keccak256(
            abi.encodePacked(
                "TippingPoint:Bond:v1",
                block.chainid,
                address(this),
                creator,
                beneficiary,
                goal,
                deadline
            )
        );
    }

    /// @notice Fetch full campaign details.
    function getCampaign(uint256 campaignId) external view returns (Campaign memory) {
        if (campaignId == 0 || campaignId >= nextCampaignId) revert CampaignNotFound();
        return _campaigns[campaignId];
    }

    /// @notice Batch-check live on-chain solvency and revocation state for off-chain pledges in 1 RPC call.
    function checkPledges(
        uint256 campaignId,
        PledgeCheckInput[] calldata items
    ) external view returns (PledgeCheckResult[] memory results) {
        if (campaignId == 0 || campaignId >= nextCampaignId) revert CampaignNotFound();
        uint256 len = items.length;
        results = new PledgeCheckResult[](len);

        for (uint256 i = 0; i < len; ++i) {
            address backer = items[i].backer;
            uint256 amount = items[i].amount;
            bytes32 nonce = pledgeNonce(campaignId, backer, amount);
            uint256 bal = tUSD8.balanceOf(backer);
            bool used = tUSD8.authorizationState(backer, nonce);

            results[i] = PledgeCheckResult({
                currentBalance: bal,
                nonceUsedOrRevoked: used,
                isSolvent: !used && amount > 0 && bal >= amount
            });
        }
    }

    // -------------------------------------------------------------------------
    // Campaign Lifecycle
    // -------------------------------------------------------------------------

    /// @notice Launch a new zero-lockup crowdfunding campaign (standard ERC-20 approve + transferFrom for creator bond).
    function createCampaign(
        address beneficiary,
        uint256 goal,
        uint256 maxCap,
        uint64 deadline,
        string calldata metadataURI
    ) external nonReentrant returns (uint256 campaignId) {
        uint256 bond = _validateCreateParams(beneficiary, goal, maxCap, deadline);

        if (bond > 0) {
            bool ok = tUSD8.transferFrom(msg.sender, address(this), bond);
            if (!ok) revert TransferFailed();
        }

        campaignId = _storeCampaign(msg.sender, beneficiary, goal, maxCap, bond, deadline, metadataURI);
    }

    /// @notice Launch a campaign gaslessly via EIP-3009 creator bond authorization (relayer pays gas, creator needs 0 tQDAY).
    function createCampaignWithAuthorization(
        address creator,
        address beneficiary,
        uint256 goal,
        uint256 maxCap,
        uint64 deadline,
        string calldata metadataURI,
        uint256 validAfter,
        uint256 validBefore,
        uint8 v,
        bytes32 r,
        bytes32 s
    ) external nonReentrant returns (uint256 campaignId) {
        if (creator == address(0)) revert InvalidAddress();
        uint256 bond = _validateCreateParams(beneficiary, goal, maxCap, deadline);

        if (bond > 0) {
            bytes32 nonce = bondNonce(creator, beneficiary, goal, deadline);
            tUSD8.receiveWithAuthorization(
                creator,
                address(this),
                bond,
                validAfter,
                validBefore,
                nonce,
                v,
                r,
                s
            );
        }

        campaignId = _storeCampaign(creator, beneficiary, goal, maxCap, bond, deadline, metadataURI);
    }

    /// @notice Permissionlessly execute atomic settlement once solvent pledges meet or exceed the goal.
    ///         - Insolvent, expired, revoked, or duplicate pledges are safely skipped via try/catch.
    ///         - If total collected < goal, the entire transaction reverts (zero funds moved, nonces untouched).
    ///         - On success, collected funds transfer immediately to `beneficiary` and bond returns to `creator`.
    function executeCampaign(
        uint256 campaignId,
        PledgeAuth[] calldata pledges
    ) external nonReentrant returns (uint256 totalSettled, uint32 settledCount, uint32 skippedCount) {
        if (campaignId == 0 || campaignId >= nextCampaignId) revert CampaignNotFound();
        if (pledges.length == 0) revert EmptyPledges();

        Campaign storage c = _campaigns[campaignId];
        if (c.status != Status.Open) revert CampaignNotOpen();
        if (block.timestamp > c.deadline) revert CampaignExpired();

        // Checks-Effects-Interactions: mark Executed prior to external calls
        c.status = Status.Executed;

        uint256 maxCap = c.maxCap;
        uint256 len = pledges.length;

        for (uint256 i = 0; i < len; ++i) {
            PledgeAuth calldata p = pledges[i];
            if (p.backer == address(0) || p.amount == 0) {
                skippedCount += 1;
                continue;
            }

            // Respect optional over-subscription cap
            if (maxCap > 0 && totalSettled + p.amount > maxCap) {
                skippedCount += 1;
                emit PledgeSkipped(
                    campaignId,
                    p.backer,
                    p.amount,
                    pledgeNonce(campaignId, p.backer, p.amount)
                );
                continue;
            }

            bytes32 expectedNonce = pledgeNonce(campaignId, p.backer, p.amount);

            try tUSD8.receiveWithAuthorization(
                p.backer,
                address(this),
                p.amount,
                p.validAfter,
                p.validBefore,
                expectedNonce,
                p.v,
                p.r,
                p.s
            ) {
                totalSettled += p.amount;
                settledCount += 1;
                emit PledgeSettled(campaignId, p.backer, p.amount, expectedNonce);
            } catch {
                skippedCount += 1;
                emit PledgeSkipped(campaignId, p.backer, p.amount, expectedNonce);
            }
        }

        // All-or-nothing guarantee: revert entire batch if goal was not met
        if (totalSettled < c.goal) {
            revert GoalNotMet(totalSettled, c.goal);
        }

        c.totalSettled = totalSettled;
        c.settledCount = settledCount;

        // Payout to beneficiary
        bool paid = tUSD8.transfer(c.beneficiary, totalSettled);
        if (!paid) revert TransferFailed();

        // Automatically refund creator anti-spam bond on successful settlement
        if (c.bondAmount > 0 && !c.bondRefunded) {
            c.bondRefunded = true;
            bool refunded = tUSD8.transfer(c.creator, c.bondAmount);
            if (!refunded) revert TransferFailed();
            emit BondRefunded(campaignId, c.creator, c.bondAmount);
        }

        emit CampaignExecuted(campaignId, msg.sender, totalSettled, settledCount, skippedCount);
    }

    /// @notice Allows the campaign creator to cancel an open campaign and reclaim their bond.
    ///         Backers never had funds locked, so no backer refund claims are needed.
    function cancelCampaign(uint256 campaignId) external nonReentrant {
        if (campaignId == 0 || campaignId >= nextCampaignId) revert CampaignNotFound();
        Campaign storage c = _campaigns[campaignId];
        if (msg.sender != c.creator) revert UnauthorizedCreator();
        if (c.status != Status.Open) revert CampaignNotOpen();

        c.status = Status.Cancelled;
        emit CampaignCancelled(campaignId, msg.sender);

        if (c.bondAmount > 0 && !c.bondRefunded) {
            c.bondRefunded = true;
            bool refunded = tUSD8.transfer(c.creator, c.bondAmount);
            if (!refunded) revert TransferFailed();
            emit BondRefunded(campaignId, c.creator, c.bondAmount);
        }
    }

    /// @notice Allows the creator to reclaim their anti-spam bond after an unfunded campaign expires.
    function reclaimExpiredBond(uint256 campaignId) external nonReentrant {
        if (campaignId == 0 || campaignId >= nextCampaignId) revert CampaignNotFound();
        Campaign storage c = _campaigns[campaignId];
        if (msg.sender != c.creator) revert UnauthorizedCreator();
        if (c.status != Status.Open) revert CampaignNotOpen();
        if (block.timestamp <= c.deadline) revert CampaignStillActive();
        if (c.bondRefunded) revert BondAlreadyRefunded();

        c.status = Status.Cancelled;
        c.bondRefunded = true;

        if (c.bondAmount > 0) {
            bool refunded = tUSD8.transfer(c.creator, c.bondAmount);
            if (!refunded) revert TransferFailed();
            emit BondRefunded(campaignId, c.creator, c.bondAmount);
        }
    }

    // -------------------------------------------------------------------------
    // Internal Helpers
    // -------------------------------------------------------------------------

    function _validateCreateParams(
        address beneficiary,
        uint256 goal,
        uint256 maxCap,
        uint64 deadline
    ) internal view returns (uint256 bond) {
        if (beneficiary == address(0)) revert InvalidAddress();
        if (goal == 0) revert InvalidGoal();
        if (maxCap != 0 && maxCap < goal) revert InvalidMaxCap();
        if (deadline <= block.timestamp) revert InvalidDeadline();
        bond = requiredBond(goal);
    }

    function _storeCampaign(
        address creator,
        address beneficiary,
        uint256 goal,
        uint256 maxCap,
        uint256 bond,
        uint64 deadline,
        string calldata metadataURI
    ) internal returns (uint256 campaignId) {
        campaignId = nextCampaignId++;
        _campaigns[campaignId] = Campaign({
            creator: creator,
            beneficiary: beneficiary,
            goal: goal,
            maxCap: maxCap,
            bondAmount: bond,
            createdAt: uint64(block.timestamp),
            deadline: deadline,
            status: Status.Open,
            bondRefunded: false,
            totalSettled: 0,
            settledCount: 0,
            metadataURI: metadataURI
        });

        emit CampaignCreated(
            campaignId,
            creator,
            beneficiary,
            goal,
            maxCap,
            bond,
            deadline,
            metadataURI
        );
    }
}
