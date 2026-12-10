# Security Architecture & Threat Model — TippingPoint

## Core Security Invariants

1. **Zero Backer Custody While Open:** Backers never transfer `tUSD8` into `TippingPoint` before settlement. Even if a campaign fails or expires, `0` backer funds are ever held by the contract.
2. **All-or-Nothing Atomic Settlement:** Inside `executeCampaign()`, if `collected < campaign.goal`, the contract reverts with `GoalNotMet`, rolling back every `receiveWithAuthorization` call made earlier in the transaction and restoring every backer's EIP-3009 nonce to unused.
3. **Front-Running Immunity:** Pledges use EIP-3009 **`receiveWithAuthorization`** (never `transferWithAuthorization`). The `tUSD8` contract enforces `require(to == msg.sender)`, so only `TippingPoint` can execute the signed pull. An attacker observing the mempool cannot redirect or prematurely pull funds.
4. **Cross-Campaign & Cross-Chain Replay Protection:** Every pledge nonce is deterministically derived on-chain:
   ```solidity
   keccak256(abi.encodePacked(
       "TippingPoint:Pledge:v1",
       block.chainid,
       address(this),
       campaignId,
       backer,
       amount
   ))
   ```
   A signature for Campaign #1 cannot be replayed on Campaign #2, cannot be replayed on another deployment, and cannot be replayed across fork (`440050`) and testnet (`44005`).
5. **Flake & Griefing Resilience:** A malicious backer who signs a large pledge and drains their wallet (or cancels their authorization) cannot brick a campaign. `executeCampaign()` wraps each `receiveWithAuthorization` call in `try/catch`, skipping insolvent/revoked pledges and emitting `PledgeSkipped`.
6. **Duplicate Submission Immunity:** Submitting the same `PledgeAuth` twice in one `executeCampaign()` call causes the second `receiveWithAuthorization` to fail inside `tUSD8` (nonce already used), which is caught and skipped without double-counting `collected`.
7. **Reentrancy Protection:** `TippingPoint` uses an explicit `nonReentrant` lock and follows Checks-Effects-Interactions (`campaign.status = Status.Executed` before external calls).
8. **Over-Subscription Cap:** Campaigns optionally define `maxCap`. Any pledge that would push `collected > maxCap` is skipped so backers are never over-charged beyond the pool ceiling.
9. **Anti-Spam Creator Bond:** Creators lock `5%` of `goal` in `tUSD8` when opening a campaign. The bond returns automatically upon successful settlement or after deadline expiry/cancellation—imposing an opportunity-cost deterrent against zero-cost campaign spam without risking creator theft.

## Key Management & Operational Safety

- **No Private Keys in Repo:** `.env` and `.env.local` are gitignored.
- **Least-Privilege Agent Keys:** The autonomous co-funding agent (`agent/src/cofund-agent.ts`) enforces an explicit `MAX_PLEDGE_TUSD8` cap before signing any EIP-712 payload and never signs unlimited ERC-20 `approve()` transactions.
- **Strict Address Pinning:** `tUSD8` is pinned immutably at deployment (`0x456569838f1d43009A91ebA4263147Afd7233483` on Aevum Testnet).
