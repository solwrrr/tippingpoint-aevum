import { NextRequest, NextResponse } from "next/server";
import { signatureToHex, verifyTypedData, type Address, type Hex } from "viem";
import {
  computePledgeNonce,
  RECEIVE_WITH_AUTHORIZATION_TYPES,
  TIPPINGPOINT_ADDRESS,
  TUSD8_EIP712_DOMAIN,
} from "@/lib/aevum";
import { listPledges, upsertPledge } from "@/lib/pledgeStore";

export async function GET(req: NextRequest) {
  const campaignId = req.nextUrl.searchParams.get("campaignId") ?? undefined;
  return NextResponse.json({ pledges: listPledges(campaignId) });
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const {
      campaignId,
      backer,
      amount,
      validAfter,
      validBefore,
      nonce,
      v,
      r,
      s,
      isAgent = false,
      label = "",
    } = body;

    if (!campaignId || !backer || !amount || !nonce || !v || !r || !s) {
      return NextResponse.json({ error: "Missing pledge fields" }, { status: 400 });
    }

    if (!TIPPINGPOINT_ADDRESS) {
      return NextResponse.json(
        { error: "NEXT_PUBLIC_TIPPINGPOINT_ADDRESS is not configured on the server" },
        { status: 500 }
      );
    }

    // 1. Verify deterministic campaign nonce matches contract formula
    const expectedNonce = computePledgeNonce(
      TIPPINGPOINT_ADDRESS,
      BigInt(campaignId),
      backer as Address,
      BigInt(amount)
    );

    if (expectedNonce.toLowerCase() !== String(nonce).toLowerCase()) {
      return NextResponse.json(
        { error: "Invalid deterministic nonce — signature is not bound to this campaign & amount" },
        { status: 400 }
      );
    }

    // 2. Cryptographically verify EIP-712 signature before persisting
    const hexSig = signatureToHex({
      r: r as Hex,
      s: s as Hex,
      v: BigInt(v),
    });

    const isValid = await verifyTypedData({
      address: backer as Address,
      domain: TUSD8_EIP712_DOMAIN,
      types: RECEIVE_WITH_AUTHORIZATION_TYPES,
      primaryType: "ReceiveWithAuthorization",
      message: {
        from: backer as Address,
        to: TIPPINGPOINT_ADDRESS,
        value: BigInt(amount),
        validAfter: BigInt(validAfter ?? 0),
        validBefore: BigInt(validBefore),
        nonce: nonce as Hex,
      },
      signature: hexSig,
    });

    if (!isValid) {
      return NextResponse.json({ error: "EIP-712 signature verification failed" }, { status: 400 });
    }

    const stored = upsertPledge({
      id: `${campaignId}-${nonce}`,
      campaignId: String(campaignId),
      backer: String(backer),
      amount: String(amount),
      validAfter: String(validAfter ?? 0),
      validBefore: String(validBefore),
      nonce: String(nonce),
      v: Number(v),
      r: String(r),
      s: String(s),
      isAgent: Boolean(isAgent),
      label: String(label).slice(0, 48),
      createdAt: Date.now(),
    });

    return NextResponse.json({ ok: true, pledge: stored }, { status: 201 });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to save pledge";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
