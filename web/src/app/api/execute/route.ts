import { NextRequest, NextResponse } from "next/server";
import { createWalletClient, http, type Address, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { AEVUM_RPC_URL, qdayAevum, TIPPINGPOINT_ADDRESS } from "@/lib/aevum";
import { TIPPINGPOINT_ABI } from "@/lib/abi";
import { listPledges } from "@/lib/pledgeStore";

/**
 * Optional gasless relayer endpoint:
 * Allows anyone to click "Execute Tipping Point (Gasless Relay)" if RELAYER_PRIVATE_KEY is set.
 */
export async function POST(req: NextRequest) {
  try {
    const relayerKey = process.env.RELAYER_PRIVATE_KEY as Hex | undefined;
    if (!relayerKey) {
      return NextResponse.json(
        { error: "Relayer not configured. Submit executeCampaign() directly from your browser wallet." },
        { status: 501 }
      );
    }
    if (!TIPPINGPOINT_ADDRESS) {
      return NextResponse.json({ error: "Contract address not configured" }, { status: 500 });
    }

    const { campaignId } = await req.json();
    const pledges = listPledges(String(campaignId));
    if (pledges.length === 0) {
      return NextResponse.json({ error: "No pledges found for campaign" }, { status: 400 });
    }

    const account = privateKeyToAccount(relayerKey);
    const walletClient = createWalletClient({
      account,
      chain: qdayAevum,
      transport: http(AEVUM_RPC_URL),
    });

    const formatted = pledges.map((p) => ({
      backer: p.backer as Address,
      amount: BigInt(p.amount),
      validAfter: BigInt(p.validAfter),
      validBefore: BigInt(p.validBefore),
      v: p.v,
      r: p.r as Hex,
      s: p.s as Hex,
    }));

    const hash = await walletClient.writeContract({
      address: TIPPINGPOINT_ADDRESS,
      abi: TIPPINGPOINT_ABI,
      functionName: "executeCampaign",
      args: [BigInt(campaignId), formatted],
    });

    return NextResponse.json({ ok: true, txHash: hash });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Relay execution failed";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
