/**
 * TippingPoint Autonomous Co-Funding Agent (QDay Aevum Testnet - Chain 44005)
 *
 * Demonstrates how an autonomous AI agent can co-fund shared resources (datasets,
 * API compute tiers, open-source bounties) using gasless EIP-3009 pledges:
 *   - Enforces a strict local spend cap (MAX_PLEDGE_TUSD8)
 *   - Never signs unlimited ERC-20 approve() calls
 *   - Needs 0 tQDAY gas to participate
 *   - Keeps its tUSD8 liquid until the exact block the pool clears its goal
 */

import {
  createPublicClient,
  defineChain,
  encodePacked,
  formatUnits,
  hexToSignature,
  http,
  keccak256,
  parseUnits,
  type Address,
  type Hex,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";

const AEVUM_CHAIN_ID = 44005;
const AEVUM_RPC = process.env.AEVUM_RPC_URL ?? "https://rpc-test.qday.info";
const TUSD8_ADDRESS: Address = (process.env.TUSD8_ADDRESS ??
  "0x456569838f1d43009A91ebA4263147Afd7233483") as Address;
const TIPPINGPOINT_ADDRESS = process.env.TIPPINGPOINT_ADDRESS as Address | undefined;
const API_URL = process.env.API_URL ?? "http://localhost:3000";
const MAX_PLEDGE_TUSD8 = Number(process.env.MAX_PLEDGE_TUSD8 ?? "2.0");

const qdayAevum = defineChain({
  id: AEVUM_CHAIN_ID,
  name: "QDay Aevum Testnet",
  nativeCurrency: { name: "tQDAY", symbol: "tQDAY", decimals: 18 },
  rpcUrls: { default: { http: [AEVUM_RPC] } },
});

const TUSD8_ABI = [
  {
    type: "function",
    name: "balanceOf",
    stateMutability: "view",
    inputs: [{ name: "account", type: "address" }],
    outputs: [{ name: "", type: "uint256" }],
  },
] as const;

const TIPPINGPOINT_ABI = [
  {
    type: "function",
    name: "getCampaign",
    stateMutability: "view",
    inputs: [{ name: "campaignId", type: "uint256" }],
    outputs: [
      {
        type: "tuple",
        components: [
          { name: "creator", type: "address" },
          { name: "beneficiary", type: "address" },
          { name: "goal", type: "uint256" },
          { name: "maxCap", type: "uint256" },
          { name: "bondAmount", type: "uint256" },
          { name: "createdAt", type: "uint64" },
          { name: "deadline", type: "uint64" },
          { name: "status", type: "uint8" },
          { name: "bondRefunded", type: "bool" },
          { name: "totalSettled", type: "uint256" },
          { name: "settledCount", type: "uint32" },
          { name: "metadataURI", type: "string" },
        ],
      },
    ],
  },
] as const;

function computePledgeNonce(
  chainId: bigint,
  contractAddress: Address,
  campaignId: bigint,
  backer: Address,
  amount: bigint
): Hex {
  return keccak256(
    encodePacked(
      ["string", "uint256", "address", "uint256", "address", "uint256"],
      ["TippingPoint:Pledge:v1", chainId, contractAddress, campaignId, backer, amount]
    )
  );
}

async function main() {
  const pk = process.env.AGENT_PRIVATE_KEY as Hex | undefined;
  const campaignIdStr = process.env.CAMPAIGN_ID ?? "1";
  const pledgeHuman = process.env.PLEDGE_AMOUNT_TUSD8 ?? "1.0";
  const agentName = process.env.AGENT_NAME ?? "Atlas-Research-Agent";

  if (!pk || !TIPPINGPOINT_ADDRESS) {
    console.error("Missing required env vars: AGENT_PRIVATE_KEY and TIPPINGPOINT_ADDRESS");
    process.exit(1);
  }

  const requestedNum = Number(pledgeHuman);
  if (!Number.isFinite(requestedNum) || requestedNum <= 0) {
    throw new Error("Invalid PLEDGE_AMOUNT_TUSD8");
  }
  if (requestedNum > MAX_PLEDGE_TUSD8) {
    throw new Error(
      `[POLICY BLOCK] Requested ${requestedNum} tUSD8 exceeds agent spend cap of ${MAX_PLEDGE_TUSD8} tUSD8`
    );
  }

  const account = privateKeyToAccount(pk);
  const client = createPublicClient({ chain: qdayAevum, transport: http(AEVUM_RPC) });
  const campaignId = BigInt(campaignIdStr);
  const amount = parseUnits(pledgeHuman, 6);

  console.log(`🤖 Agent:      ${agentName} (${account.address})`);
  console.log(`🎯 Campaign:   #${campaignId} on ${TIPPINGPOINT_ADDRESS}`);

  // 1. Check live on-chain balance & campaign status
  const [balance, campaign] = await Promise.all([
    client.readContract({
      address: TUSD8_ADDRESS,
      abi: TUSD8_ABI,
      functionName: "balanceOf",
      args: [account.address],
    }),
    client.readContract({
      address: TIPPINGPOINT_ADDRESS,
      abi: TIPPINGPOINT_ABI,
      functionName: "getCampaign",
      args: [campaignId],
    }),
  ]);

  console.log(`💰 Balance:    ${formatUnits(balance, 6)} tUSD8 (0 tQDAY needed)`);
  if (campaign.status !== 0) {
    throw new Error(`Campaign #${campaignId} is no longer Open (status=${campaign.status})`);
  }
  if (balance < amount) {
    throw new Error(
      `Insufficient tUSD8 balance (${formatUnits(balance, 6)} < ${pledgeHuman}). Refusing to sign insolvent pledge.`
    );
  }

  // 2. Compute deterministic EIP-3009 nonce bound strictly to this campaign
  const nonce = computePledgeNonce(
    BigInt(AEVUM_CHAIN_ID),
    TIPPINGPOINT_ADDRESS,
    campaignId,
    account.address,
    amount
  );

  const validAfter = 0n;
  const validBefore = BigInt(campaign.deadline) + 3600n;

  // 3. Sign EIP-712 ReceiveWithAuthorization (Zero Gas, Zero Lockup!)
  const signature = await account.signTypedData({
    domain: {
      name: "tUSD8",
      version: "2",
      chainId: AEVUM_CHAIN_ID,
      verifyingContract: TUSD8_ADDRESS,
    },
    types: {
      ReceiveWithAuthorization: [
        { name: "from", type: "address" },
        { name: "to", type: "address" },
        { name: "value", type: "uint256" },
        { name: "validAfter", type: "uint256" },
        { name: "validBefore", type: "uint256" },
        { name: "nonce", type: "bytes32" },
      ],
    },
    primaryType: "ReceiveWithAuthorization",
    message: {
      from: account.address,
      to: TIPPINGPOINT_ADDRESS,
      value: amount,
      validAfter,
      validBefore,
      nonce,
    },
  });

  const { v, r, s, yParity } = hexToSignature(signature);
  const vNum = v !== undefined ? Number(v) : (yParity === 0 ? 27 : 28);

  // 4. Submit signed pledge to TippingPoint relay API
  const res = await fetch(`${API_URL}/api/pledges`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      campaignId: campaignId.toString(),
      backer: account.address,
      amount: amount.toString(),
      validAfter: validAfter.toString(),
      validBefore: validBefore.toString(),
      nonce,
      v: vNum,
      r,
      s,
      isAgent: true,
      label: agentName,
    }),
  });

  const payload = await res.json();
  if (!res.ok) {
    throw new Error(`API rejected pledge: ${JSON.stringify(payload)}`);
  }

  console.log(`✅ Signed & submitted ${pledgeHuman} tUSD8 zero-lockup pledge!`);
  console.log(`🔒 Nonce:      ${nonce}`);
  console.log(`ℹ️  Funds remain in agent wallet until Campaign #${campaignId} clears its tipping point.`);
}

main().catch((err) => {
  console.error("❌ Agent error:", err.message ?? err);
  process.exit(1);
});
