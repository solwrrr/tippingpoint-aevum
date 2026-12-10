import {
  createPublicClient,
  defineChain,
  encodePacked,
  http,
  keccak256,
  type Address,
  type Hex,
  type PublicClient,
} from "viem";

export const AEVUM_CHAIN_ID = Number(process.env.NEXT_PUBLIC_CHAIN_ID ?? 44005);
export const AEVUM_RPC_URL =
  process.env.NEXT_PUBLIC_RPC_URL ?? "https://rpc-test.qday.info";
export const AEVUM_EXPLORER_URL =
  process.env.NEXT_PUBLIC_EXPLORER_URL ?? "https://explorer-test.qday.info";
export const TUSD8_ADDRESS: Address = (process.env.NEXT_PUBLIC_TUSD8_ADDRESS ??
  "0x456569838f1d43009A91ebA4263147Afd7233483") as Address;
export const TIPPINGPOINT_ADDRESS = (process.env.NEXT_PUBLIC_TIPPINGPOINT_ADDRESS ??
  "") as Address;

export const qdayAevum = defineChain({
  id: AEVUM_CHAIN_ID,
  name: "QDay Aevum Testnet",
  nativeCurrency: { name: "tQDAY", symbol: "tQDAY", decimals: 18 },
  rpcUrls: {
    default: { http: [AEVUM_RPC_URL] },
  },
  blockExplorers: {
    default: { name: "Aevum Explorer", url: AEVUM_EXPLORER_URL },
  },
  contracts: {
    multicall3: {
      address: "0xcA11bde05977b3631167028862bE2a173976CA11",
    },
  },
  testnet: true,
});

export function getPublicClient(): PublicClient {
  return createPublicClient({
    chain: qdayAevum,
    transport: http(AEVUM_RPC_URL),
  });
}

export const TUSD8_EIP712_DOMAIN = {
  name: "tUSD8",
  version: "2",
  chainId: AEVUM_CHAIN_ID,
  verifyingContract: TUSD8_ADDRESS,
} as const;

export const RECEIVE_WITH_AUTHORIZATION_TYPES = {
  ReceiveWithAuthorization: [
    { name: "from", type: "address" },
    { name: "to", type: "address" },
    { name: "value", type: "uint256" },
    { name: "validAfter", type: "uint256" },
    { name: "validBefore", type: "uint256" },
    { name: "nonce", type: "bytes32" },
  ],
} as const;

export const CANCEL_AUTHORIZATION_TYPES = {
  CancelAuthorization: [
    { name: "authorizer", type: "address" },
    { name: "nonce", type: "bytes32" },
  ],
} as const;

export function computePledgeNonce(
  contractAddress: Address,
  campaignId: bigint,
  backer: Address,
  amount: bigint,
  chainId: bigint = BigInt(AEVUM_CHAIN_ID)
): Hex {
  return keccak256(
    encodePacked(
      ["string", "uint256", "address", "uint256", "address", "uint256"],
      ["TippingPoint:Pledge:v1", chainId, contractAddress, campaignId, backer, amount]
    )
  );
}

/**
 * QDay Aevum RPC limits eth_getLogs to at most 1,000 blocks per call.
 * This helper transparently chunks large block ranges into <= 950-block windows.
 */
export async function getLogsChunked<T extends Record<string, unknown>>(
  client: PublicClient,
  params: {
    address: Address;
    fromBlock: bigint;
    toBlock: bigint;
    event?: unknown;
  },
  chunkSize = 950n
): Promise<T[]> {
  const logs: T[] = [];
  let cursor = params.fromBlock;

  while (cursor <= params.toBlock) {
    const end = cursor + chunkSize - 1n < params.toBlock ? cursor + chunkSize - 1n : params.toBlock;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const batch = await (client as any).getLogs({
      address: params.address,
      event: params.event,
      fromBlock: cursor,
      toBlock: end,
    });
    logs.push(...batch);
    cursor = end + 1n;
  }
  return logs;
}

export function explorerTxUrl(hash: string): string {
  return `${AEVUM_EXPLORER_URL}/tx/${hash}`;
}

export function explorerAddressUrl(address: string): string {
  return `${AEVUM_EXPLORER_URL}/address/${address}`;
}

export function shortAddr(addr: string): string {
  if (!addr || addr.length < 10) return addr;
  return `${addr.slice(0, 6)}...${addr.slice(-4)}`;
}
