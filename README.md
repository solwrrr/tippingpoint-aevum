# TippingPoint — Zero-Lockup Conditional Crowdfunding on QDay Aevum

> **Track:** Crowdfunding | **Network:** QDay Aevum Testnet (Chain ID `44005`) | **Asset:** `tUSD8` (`0x456569838f1d43009A91ebA4263147Afd7233483`)

**TippingPoint** is a gasless, zero-lockup assurance contract protocol built on QDay Aevum. Backers fund crowdfunding campaigns, group-buys, or shared AI-agent resource pools by signing off-chain **EIP-3009 `receiveWithAuthorization`** pledges—meaning **zero `tQDAY` gas to pledge** and **zero funds locked in escrow** until the exact block the funding goal is crossed.

---

## Why TippingPoint?

Traditional crypto crowdfunding forces backers to lock stablecoins into an escrow contract for days or weeks while waiting to see if a campaign hits its target. If the campaign fails, everyone wastes gas claiming refunds and capital sits exposed to smart contract risk the entire time.

**TippingPoint eliminates escrow lockup completely:**

1. **Zero Gas, Zero Lockup Pledges:** Backers sign an off-chain EIP-712 message bound to a deterministic campaign nonce. Their `tUSD8` stays in their own wallet while the campaign is open.
2. **Real-Time Solvency Tracking:** Because funds remain liquid in backer wallets, TippingPoint queries `tUSD8.balanceOf()` and `tUSD8.authorizationState()` on-chain in real time—separating **Gross Pledged** from **Solvent Backed Liquidity**.
3. **Flake-Proof Atomic Settlement:** Once solvent pledges cross 100% of the goal, *anyone* (human, creator, or relayer) calls `executeCampaign()`. The contract loops through pledges with `try/catch`:
   - Insolvent or revoked pledges are safely skipped without breaking settlement.
   - Valid pledges pull atomically in a single Aevum transaction.
   - **All-or-Nothing Guarantee:** If collected `tUSD8` is even `1` base unit short of `goal`, the entire transaction reverts—every pulled pledge rolls back and nobody pays a cent.
4. **1-Click On-Chain Revocation:** Backers can cancel their pledge anytime before settlement via `tUSD8.cancelAuthorization()`—no creator permission required.
5. **Dual Human + AI Agent Co-Funding:** Includes a lightweight autonomous agent CLI (`agent/src/cofund-agent.ts`) that discovers open pools, verifies budget caps, and contributes gasless EIP-3009 pledges alongside humans.

---

## Architecture

```
                         Off-Chain Pledge Pool
   Human Backer (Browser) ───┐
   [0 tQDAY gas, EIP-712]    │
                             ├──▶ POST /api/pledges (verifies EIP-712 sig + deterministic nonce)
   AI Agent (CLI Script) ────┘               │
   [0 tQDAY gas, EIP-712]                    ▼
                               Live Solvency Poller (TippingPoint.checkPledges)
                               • Queries tUSD8.balanceOf(backer)
                               • Queries tUSD8.authorizationState(backer, nonce)
                               • Flags SOLVENT / INSOLVENT (FLAKE) / REVOKED
                                             │
                                  Solvent >= Goal (100%)
                                             ▼
                         Permissionless executeCampaign(id, pledges[])
                              ┌──────────────────────────────┐
                              │   TippingPoint.sol (Aevum)   │
                              │   Compiled: evm = shanghai   │
                              ├──────────────────────────────┤
                              │ for each pledge:             │
                              │   try tUSD8.receiveWithAuth  │
                              │   catch -> emit PledgeSkipped│
                              │ require(collected >= goal)   │
                              │ transfer(beneficiary, total) │
                              │ refund(creator, bond)        │
                              └──────────────────────────────┘
```

---

## QDay Aevum Testnet Configuration

| Parameter | Value |
|---|---|
| **Network Name** | QDay Aevum Testnet |
| **Chain ID** | `44005` |
| **RPC Endpoint** | `https://rpc-test.qday.info` (HTTPS only) |
| **Block Explorer** | `https://explorer-test.qday.info` |
| **Gas Token** | `tQDAY` (18 decimals) |
| **Stablecoin (`tUSD8`)** | `0x456569838f1d43009A91ebA4263147Afd7233483` (6 decimals, EIP-3009) |
| **EVM Target** | `shanghai` (explicitly pinned in `contracts/foundry.toml` to avoid Cancun `MCOPY` opcode failures) |
| **Log Query Strategy** | Chunked `eth_getLogs` (`<= 1,000` blocks per call via `web/src/lib/aevum.ts`) |

### Deployment Record (Update After Running `make deploy-aevum`)

- **TippingPoint Contract:** `0x47E09186df0DaAA604c9C7d472D1B18C2aE5b4f1` ([View on Aevum Explorer](https://explorer-test.qday.info))
- **Deployed Commit:** `f9dd046`
- **Sample Settlement Tx:** `0x69a4efba48df5bdc88a6a11742eec7fe88ffd8c9484e1300c71bc8442274acb1`
- **Website:** `https://tippingpoint-aevum.vercel.app/`

> *Note: QDay Aevum explorer contract verification is currently disabled upstream; full source code and exact commit hash are provided in this repository.*

---

## Quick Start

### Prerequisites
- [Foundry](https://book.getfoundry.sh/getting-started/installation) (`forge`, `cast`)
- Node.js `>= 20` and `npm`
- Test tokens from QDay Discord (`/faucet`) or [faucet.qday.info](https://faucet.qday.info)

### 1. Run Smart Contract Tests (Unit + Fuzz)

```bash
cd contracts
forge install foundry-rs/forge-std --no-commit
forge test -vvv
```

### 2. Run Live Aevum Fork Tests (Against Real `tUSD8`)

```bash
cd contracts
forge test --match-path test/AevumFork.t.sol --fork-url https://rpc-test.qday.info -vvv
```

### 3. Deploy `TippingPoint.sol` to QDay Aevum Testnet (Chain `44005`)

```bash
cd contracts
export PRIVATE_KEY=0xYOUR_TESTNET_PRIVATE_KEY
export TUSD8_ADDRESS=0x456569838f1d43009A91ebA4263147Afd7233483
forge script script/DeployTippingPoint.s.sol:DeployTippingPoint \
  --rpc-url https://rpc-test.qday.info \
  --private-key $PRIVATE_KEY \
  --broadcast -vvv
```

Copy the printed `TippingPoint` address into `web/.env.local`.

### 4. Run the Web App

```bash
cd web
cp .env.example .env.local
# Edit .env.local and set NEXT_PUBLIC_TIPPINGPOINT_ADDRESS=0x...
npm install
npm run dev
```

Open `http://localhost:3000`. Connect MetaMask/Rabby (or click **Switch to QDay Aevum**), create a campaign, collect gasless EIP-3009 pledges, and execute atomic settlement.

> **Instant Judge Preview:** The UI also includes a **Demo Sandbox Mode** toggle so anyone without testnet tokens can click through the exact zero-lockup pledge, live insolvency/flake detection, revocation, and atomic settlement flow immediately.

### 5. Run the AI Agent Co-Funding CLI

```bash
cd agent
npm install
export AGENT_PRIVATE_KEY=0xYOUR_AGENT_TEST_WALLET_KEY
export TIPPINGPOINT_ADDRESS=0xYOUR_DEPLOYED_CONTRACT
export API_URL=http://localhost:3000
export CAMPAIGN_ID=1
export PLEDGE_AMOUNT_TUSD8=1.0
npm run pledge
```

---

## Judging Criteria Mapping

| Criterion | How TippingPoint Addresses It |
|---|---|
| **Innovation & Originality** | First zero-lockup EIP-3009 assurance contract in the Crowdfunding track—replaces escrow custody with cryptographic conditional pulls. |
| **Technical Quality** | Compiled for `shanghai`, deterministic nonce binding, `try/catch` flake resilience, chunked 1,000-block log reader, Foundry unit + fuzz + Aevum fork tests. |
| **Safety, Trust & Controls** | Zero idle backer TVL during fundraising, front-run-proof `receiveWithAuthorization`, instant 1-click revocation, refundable 5% creator anti-spam bond, atomic revert protection. |
| **UX & Demo Readiness** | Zero-gas pledging for backers (0 `tQDAY` required), live dual progress bar (Gross vs. Solvent liquidity), real-time flake badges, explorer receipt links. |
| **Agentic Payments** | Autonomous TypeScript agent co-funds shared campaigns with strict per-campaign spend caps and gasless EIP-3009 signatures. |

---

## Assumptions, Limitations & Roadmap

- **Assumptions:** Backers hold `tUSD8` at settlement time; off-chain pledge signatures are stored in the app relay store (file-backed JSON for hackathon simplicity, trivially swappable to Postgres/IPFS).
- **Limitations:** Gas scales linearly with number of backers in one batch (~65k gas per pledge; Aevum blocks comfortably settle dozens of backers in a single transaction).
- **Roadmap:** Multi-batch Merkle/tranche settlement for 1,000+ backer campaigns, post-quantum signature aggregation for pledges, and automated milestone-gated creator releases.

---

## License & Credits

MIT License. Network parameters and Aevum gotchas (`evm_version = "shanghai"`, 1,000-block log chunking, `tUSD8` EIP-712 domain) follow the official `qday-io/aevum-starter-kit` documentation.
