# 3-Minute Hackathon Demo Video Script — TippingPoint

Keep the video tight, visual, and focused on **live QDay Aevum Testnet (44005) transactions**.

---

## 0:00 – 0:30 | The Hook & Problem
- **Show:** Landing dashboard of TippingPoint connected to QDay Aevum Testnet (`Chain 44005`).
- **Say:** "Crypto crowdfunding has a broken UX: backers lock stablecoins in an escrow contract for weeks, pay gas twice, and take smart-contract risk even if the project fails. TippingPoint uses QDay Aevum's native `tUSD8` EIP-3009 authorizations to create **zero-lockup conditional crowdfunding**—your money never leaves your wallet until the exact block the goal is met."

## 0:30 – 1:05 | Create a Campaign (Anti-Spam Bond)
- **Action:** Click **Launch Campaign** -> Title: `"Shared Post-Quantum Dataset Pool"`, Goal: `3.00 tUSD8`, Max Cap: `4.00 tUSD8`, Duration: `24 hours`.
- **Show:** Approve + Create tx confirming on Aevum Testnet (`0.15 tUSD8` refundable 5% anti-spam bond locked).
- **Say:** "Creators post a small refundable 5% bond to stop spam. Zero backer funds sit in this contract."

## 1:05 – 1:50 | Gasless Pledges (Human + AI Agent) & Zero Lockup Proof
- **Action:**
  1. Wallet A (even with `0 tQDAY` gas!) signs a `1.50 tUSD8` EIP-712 pledge. Point out: **0 gas paid, Wallet A's `tUSD8` balance did NOT drop.**
  2. Wallet B signs a `1.50 tUSD8` pledge. Gross Pledged hits `3.00 / 3.00 tUSD8` (100%!).
  3. Run `cd agent && npm run pledge` in a split terminal: an autonomous AI agent evaluates the pool and signs a `1.00 tUSD8` over-subscription pledge.

## 1:50 – 2:25 | Live Insolvency (Flake) Detection & Atomic Execution
- **Action:**
  1. Deliberately transfer `tUSD8` out of Wallet B (or click **Revoke Pledge**).
  2. Watch the UI's live solvency tracker immediately flip Wallet B to **INSOLVENT / FLAKE** and drop Solvent Liquidity to `2.50 / 3.00` (if before Agent) or `2.50` -> add Wallet C `0.50` -> back to `3.00 / 3.00 SOLVENT`.
  3. Click **Execute Tipping Point**.
- **Show:** Single transaction confirms on `https://explorer-test.qday.info/tx/...`.
- **Highlight Events on Explorer:**
  - `PledgeSkipped` for the insolvent/revoked Wallet B (did NOT brick settlement!)
  - `PledgeSettled` for Wallet A + AI Agent + Wallet C
  - `CampaignExecuted` — beneficiary receives `3.00 tUSD8`, creator gets their `0.15 tUSD8` bond back in the exact same block.

## 2:25 – 3:00 | Security & Close
- **Show:** Terminal output of `forge test -vvv` (all unit, fuzz, and Aevum fork tests passing).
- **Say:** "No idle escrow TVL. Front-run-proof `receiveWithAuthorization` with deterministic campaign nonces. Instant 1-click backer revocation. Built natively for QDay Aevum `tUSD8`."
