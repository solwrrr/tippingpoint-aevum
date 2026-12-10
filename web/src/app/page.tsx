"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  createWalletClient,
  custom,
  formatUnits,
  hexToSignature,
  parseUnits,
  type Address,
  type Hex,
} from "viem";
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  ExternalLink,
  Flame,
  Plus,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Undo2,
  User,
  Wallet,
  Zap,
} from "lucide-react";
import {
  AEVUM_CHAIN_ID,
  AEVUM_RPC_URL,
  CANCEL_AUTHORIZATION_TYPES,
  computePledgeNonce,
  explorerAddressUrl,
  explorerTxUrl,
  getPublicClient,
  qdayAevum,
  RECEIVE_WITH_AUTHORIZATION_TYPES,
  shortAddr,
  TIPPINGPOINT_ADDRESS,
  TUSD8_ADDRESS,
  TUSD8_EIP712_DOMAIN,
} from "@/lib/aevum";
import { TIPPINGPOINT_ABI, TUSD8_ABI } from "@/lib/abi";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface CampaignMetadata {
  title: string;
  category: string;
  description: string;
}

interface CampaignView {
  id: string;
  creator: Address;
  beneficiary: Address;
  goal: bigint;
  maxCap: bigint;
  bondAmount: bigint;
  deadline: number;
  status: 0 | 1 | 2; // 0 Open, 1 Executed, 2 Cancelled
  totalSettled: bigint;
  settledCount: number;
  meta: CampaignMetadata;
  txHash?: string;
}

interface PledgeView {
  id: string;
  campaignId: string;
  backer: Address;
  amount: bigint;
  validAfter: bigint;
  validBefore: bigint;
  nonce: Hex;
  v: number;
  r: Hex;
  s: Hex;
  isAgent: boolean;
  label?: string;
  // Live solvency state
  currentBalance: bigint;
  nonceUsedOrRevoked: boolean;
  isSolvent: boolean;
}

// ---------------------------------------------------------------------------
// Built-in Interactive Sandbox Data (so judges can test immediately without tokens)
// ---------------------------------------------------------------------------

const INITIAL_SANDBOX_CAMPAIGNS: CampaignView[] = [
  {
    id: "1",
    creator: "0x71C7656EC7ab88b098defB751B7401B5f6d8976F",
    beneficiary: "0x71C7656EC7ab88b098defB751B7401B5f6d8976F",
    goal: 3_000_000n,
    maxCap: 4_000_000n,
    bondAmount: 150_000n,
    deadline: Math.floor(Date.now() / 1000) + 86400 * 3,
    status: 0,
    totalSettled: 0n,
    settledCount: 0,
    meta: {
      title: "Shared Post-Quantum ML-DSA Benchmark Dataset",
      category: "Public Goods + AI",
      description:
        "Co-fund an open benchmark dataset for post-quantum signature verification on QDay Aevum. Zero funds leave your wallet unless we cross 3.00 tUSD8.",
    },
  },
  {
    id: "2",
    creator: "0x2B5AD5c4795c026514f8317c7a215E218DcCD6cF",
    beneficiary: "0x2B5AD5c4795c026514f8317c7a215E218DcCD6cF",
    goal: 10_000_000n,
    maxCap: 12_000_000n,
    bondAmount: 500_000n,
    deadline: Math.floor(Date.now() / 1000) + 86400 * 5,
    status: 0,
    totalSettled: 0n,
    settledCount: 0,
    meta: {
      title: "Group-Buy: Enterprise RPC Indexing Node (40% Discount)",
      category: "Group Buy",
      description:
        "10 builders splitting a dedicated archive node subscription. Sign gasless EIP-3009 pledges—only settles atomically if all 10.00 tUSD8 are solvent.",
    },
  },
];

const INITIAL_SANDBOX_PLEDGES: PledgeView[] = [
  {
    id: "sb-1",
    campaignId: "1",
    backer: "0x1111111111111111111111111111111111111111",
    amount: 1_500_000n,
    validAfter: 0n,
    validBefore: BigInt(Math.floor(Date.now() / 1000) + 90000),
    nonce: "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
    v: 27,
    r: "0x1111111111111111111111111111111111111111111111111111111111111111",
    s: "0x2222222222222222222222222222222222222222222222222222222222222222",
    isAgent: false,
    label: "Alice (Zero-Gas Human)",
    currentBalance: 4_200_000n,
    nonceUsedOrRevoked: false,
    isSolvent: true,
  },
  {
    id: "sb-2",
    campaignId: "1",
    backer: "0x2222222222222222222222222222222222222222",
    amount: 1_000_000n,
    validAfter: 0n,
    validBefore: BigInt(Math.floor(Date.now() / 1000) + 90000),
    nonce: "0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
    v: 28,
    r: "0x3333333333333333333333333333333333333333333333333333333333333333",
    s: "0x4444444444444444444444444444444444444444444444444444444444444444",
    isAgent: false,
    label: "Bob (Can Simulate Flake)",
    currentBalance: 2_500_000n,
    nonceUsedOrRevoked: false,
    isSolvent: true,
  },
  {
    id: "sb-3",
    campaignId: "1",
    backer: "0x3333333333333333333333333333333333333333",
    amount: 1_000_000n,
    validAfter: 0n,
    validBefore: BigInt(Math.floor(Date.now() / 1000) + 90000),
    nonce: "0xcccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc",
    v: 27,
    r: "0x5555555555555555555555555555555555555555555555555555555555555555",
    s: "0x6666666666666666666666666666666666666666666666666666666666666666",
    isAgent: true,
    label: "Atlas-Research-Agent",
    currentBalance: 8_000_000n,
    nonceUsedOrRevoked: false,
    isSolvent: true,
  },
];

function parseMetadata(uri: string, id: string): CampaignMetadata {
  try {
    const obj = JSON.parse(uri);
    return {
      title: obj.title || `Campaign #${id}`,
      category: obj.category || "Crowdfunding",
      description: obj.description || "",
    };
  } catch {
    return {
      title: `Campaign #${id}`,
      category: "Crowdfunding",
      description: uri || "Zero-lockup conditional pool on QDay Aevum.",
    };
  }
}

export default function HomePage() {
  const hasContract = Boolean(TIPPINGPOINT_ADDRESS);
  const [mode, setMode] = useState<"live" | "sandbox">(hasContract ? "live" : "sandbox");

  // Wallet state
  const [account, setAccount] = useState<Address | null>(null);
  const [chainId, setChainId] = useState<number | null>(null);
  const [tusd8Bal, setTusd8Bal] = useState<bigint>(0n);
  const [tqdayBal, setTqdayBal] = useState<bigint>(0n);

  // Campaign & pledge state
  const [campaigns, setCampaigns] = useState<CampaignView[]>(INITIAL_SANDBOX_CAMPAIGNS);
  const [pledgesByCampaign, setPledgesByCampaign] = useState<Record<string, PledgeView[]>>({
    "1": INITIAL_SANDBOX_PLEDGES,
    "2": [],
  });
  const [selectedId, setSelectedId] = useState<string>("1");

  // UI feedback & forms
  const [busy, setBusy] = useState<string | null>(null);
  const [banner, setBanner] = useState<{ type: "ok" | "err" | "info"; text: string; tx?: string } | null>(
    null
  );
  const [showCreate, setShowCreate] = useState(false);

  // Create form fields
  const [newTitle, setNewTitle] = useState("");
  const [newCategory, setNewCategory] = useState("Public Goods");
  const [newDesc, setNewDesc] = useState("");
  const [newGoal, setNewGoal] = useState("3.00");
  const [newMaxCap, setNewMaxCap] = useState("4.00");
  const [newDays, setNewDays] = useState("3");

  // Pledge form fields
  const [pledgeAmount, setPledgeAmount] = useState("1.00");
  const [pledgeLabel, setPledgeLabel] = useState("");

  // -------------------------------------------------------------------------
  // Wallet Connection & Network Switch
  // -------------------------------------------------------------------------

  const getEthereum = () => {
    if (typeof window === "undefined") return null;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return (window as any).ethereum ?? null;
  };

  const refreshWalletBalances = useCallback(async (addr: Address) => {
    try {
      const pub = getPublicClient();
      const [gas, token] = await Promise.all([
        pub.getBalance({ address: addr }),
        pub.readContract({
          address: TUSD8_ADDRESS,
          abi: TUSD8_ABI,
          functionName: "balanceOf",
          args: [addr],
        }),
      ]);
      setTqdayBal(gas);
      setTusd8Bal(token);
    } catch {
      // RPC unreachable in offline preview
    }
  }, []);

  const connectWallet = async () => {
    const eth = getEthereum();
    if (!eth) {
      setBanner({ type: "err", text: "No browser wallet detected. Install MetaMask or Rabby." });
      return;
    }
    try {
      const accounts: string[] = await eth.request({ method: "eth_requestAccounts" });
      const cidHex: string = await eth.request({ method: "eth_chainId" });
      const addr = accounts[0] as Address;
      setAccount(addr);
      setChainId(parseInt(cidHex, 16));
      await refreshWalletBalances(addr);
    } catch (err) {
      setBanner({ type: "err", text: err instanceof Error ? err.message : "Wallet connect cancelled" });
    }
  };

  const switchToAevum = async () => {
    const eth = getEthereum();
    if (!eth) return;
    const hexId = `0x${AEVUM_CHAIN_ID.toString(16)}`;
    try {
      await eth.request({ method: "wallet_switchEthereumChain", params: [{ chainId: hexId }] });
      setChainId(AEVUM_CHAIN_ID);
    } catch {
      await eth.request({
        method: "wallet_addEthereumChain",
        params: [
          {
            chainId: hexId,
            chainName: "QDay Aevum Testnet",
            nativeCurrency: { name: "tQDAY", symbol: "tQDAY", decimals: 18 },
            rpcUrls: [AEVUM_RPC_URL],
            blockExplorerUrls: ["https://explorer-test.qday.info"],
          },
        ],
      });
      setChainId(AEVUM_CHAIN_ID);
    }
  };

  // -------------------------------------------------------------------------
  // Live Aevum Chain Loader (with Live Solvency Checks)
  // -------------------------------------------------------------------------

  const loadLiveState = useCallback(async () => {
    if (!TIPPINGPOINT_ADDRESS) return;
    setBusy("Refreshing Aevum Testnet state...");
    try {
      const pub = getPublicClient();
      const nextId = await pub.readContract({
        address: TIPPINGPOINT_ADDRESS,
        abi: TIPPINGPOINT_ABI,
        functionName: "nextCampaignId",
      });

      const loadedCampaigns: CampaignView[] = [];
      const loadedPledges: Record<string, PledgeView[]> = {};

      for (let i = 1n; i < nextId; i++) {
        const c = await pub.readContract({
          address: TIPPINGPOINT_ADDRESS,
          abi: TIPPINGPOINT_ABI,
          functionName: "getCampaign",
          args: [i],
        });
        const idStr = i.toString();
        loadedCampaigns.push({
          id: idStr,
          creator: c.creator,
          beneficiary: c.beneficiary,
          goal: c.goal,
          maxCap: c.maxCap,
          bondAmount: c.bondAmount,
          deadline: Number(c.deadline),
          status: c.status as 0 | 1 | 2,
          totalSettled: c.totalSettled,
          settledCount: Number(c.settledCount),
          meta: parseMetadata(c.metadataURI, idStr),
        });

        // Fetch off-chain signed pledges from API & verify live on-chain solvency in 1 call
        const res = await fetch(`/api/pledges?campaignId=${idStr}`);
        const json = await res.json();
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const rawPledges: any[] = json.pledges ?? [];

        if (rawPledges.length > 0) {
          const checks = await pub.readContract({
            address: TIPPINGPOINT_ADDRESS,
            abi: TIPPINGPOINT_ABI,
            functionName: "checkPledges",
            args: [
              i,
              rawPledges.map((p) => ({
                backer: p.backer as Address,
                amount: BigInt(p.amount),
              })),
            ],
          });

          loadedPledges[idStr] = rawPledges.map((p, idx) => ({
            id: p.id,
            campaignId: idStr,
            backer: p.backer as Address,
            amount: BigInt(p.amount),
            validAfter: BigInt(p.validAfter),
            validBefore: BigInt(p.validBefore),
            nonce: p.nonce as Hex,
            v: Number(p.v),
            r: p.r as Hex,
            s: p.s as Hex,
            isAgent: Boolean(p.isAgent),
            label: p.label,
            currentBalance: checks[idx].currentBalance,
            nonceUsedOrRevoked: checks[idx].nonceUsedOrRevoked,
            isSolvent: checks[idx].isSolvent,
          }));
        } else {
          loadedPledges[idStr] = [];
        }
      }

      setCampaigns(loadedCampaigns.reverse());
      setPledgesByCampaign(loadedPledges);
      if (loadedCampaigns.length > 0 && !loadedCampaigns.some((c) => c.id === selectedId)) {
        setSelectedId(loadedCampaigns[0].id);
      }
    } catch (err) {
      setBanner({
        type: "err",
        text: err instanceof Error ? err.message : "Failed to read Aevum Testnet state",
      });
    } finally {
      setBusy(null);
    }
  }, [selectedId]);

  useEffect(() => {
    if (mode === "live" && hasContract) {
      loadLiveState();
    } else if (mode === "sandbox") {
      setCampaigns(INITIAL_SANDBOX_CAMPAIGNS);
      setPledgesByCampaign({ "1": INITIAL_SANDBOX_PLEDGES, "2": [] });
      setSelectedId("1");
    }
  }, [mode, hasContract, loadLiveState]);

  // -------------------------------------------------------------------------
  // Selected Campaign Metrics (Gross vs. Live Solvent Liquidity)
  // -------------------------------------------------------------------------

  const selectedCampaign = useMemo(
    () => campaigns.find((c) => c.id === selectedId) ?? campaigns[0] ?? null,
    [campaigns, selectedId]
  );

  const selectedPledges = useMemo(
    () => (selectedCampaign ? pledgesByCampaign[selectedCampaign.id] ?? [] : []),
    [pledgesByCampaign, selectedCampaign]
  );

  const metrics = useMemo(() => {
    if (!selectedCampaign) {
      return { gross: 0n, solvent: 0n, flakeCount: 0, revokedCount: 0, ready: false };
    }
    let gross = 0n;
    let solvent = 0n;
    let flakeCount = 0;
    let revokedCount = 0;

    // Also track cumulative pledged per backer so duplicate wallet pledges don't overstate solvency
    const usedByBacker = new Map<string, bigint>();

    for (const p of selectedPledges) {
      gross += p.amount;
      if (p.nonceUsedOrRevoked) {
        revokedCount++;
        continue;
      }
      const key = p.backer.toLowerCase();
      const alreadyCommitted = usedByBacker.get(key) ?? 0n;
      if (p.isSolvent && p.currentBalance >= alreadyCommitted + p.amount) {
        solvent += p.amount;
        usedByBacker.set(key, alreadyCommitted + p.amount);
      } else {
        flakeCount++;
      }
    }

    return {
      gross,
      solvent,
      flakeCount,
      revokedCount,
      ready: selectedCampaign.status === 0 && solvent >= selectedCampaign.goal,
    };
  }, [selectedCampaign, selectedPledges]);

  // -------------------------------------------------------------------------
  // Actions: Create Campaign, Sign Gasless Pledge, Revoke, Execute Settlement
  // -------------------------------------------------------------------------

  const handleCreateCampaign = async (e: React.FormEvent) => {
    e.preventDefault();
    const goalUnits = parseUnits(newGoal || "1", 6);
    const maxCapUnits = newMaxCap ? parseUnits(newMaxCap, 6) : 0n;
    const bondUnits = (goalUnits * 500n) / 10_000n;
    const deadlineSec = Math.floor(Date.now() / 1000) + Number(newDays || 3) * 86400;
    const metaObj: CampaignMetadata = {
      title: newTitle || "Untitled Assurance Pool",
      category: newCategory,
      description: newDesc || "Zero-lockup conditional crowdfunding pool on QDay Aevum.",
    };

    if (mode === "sandbox") {
      const nextId = String(campaigns.length + 1);
      const created: CampaignView = {
        id: nextId,
        creator: account ?? "0x71C7656EC7ab88b098defB751B7401B5f6d8976F",
        beneficiary: account ?? "0x71C7656EC7ab88b098defB751B7401B5f6d8976F",
        goal: goalUnits,
        maxCap: maxCapUnits,
        bondAmount: bondUnits,
        deadline: deadlineSec,
        status: 0,
        totalSettled: 0n,
        settledCount: 0,
        meta: metaObj,
      };
      setCampaigns([created, ...campaigns]);
      setPledgesByCampaign({ ...pledgesByCampaign, [nextId]: [] });
      setSelectedId(nextId);
      setShowCreate(false);
      setBanner({
        type: "ok",
        text: `[Sandbox] Campaign #${nextId} launched with ${formatUnits(bondUnits, 6)} tUSD8 refundable creator bond.`,
      });
      return;
    }

    const eth = getEthereum();
    if (!eth || !account || !TIPPINGPOINT_ADDRESS) {
      setBanner({ type: "err", text: "Connect wallet on QDay Aevum Testnet first." });
      return;
    }

    try {
      setBusy("Step 1/2: Approving 5% refundable creator bond...");
      const wallet = createWalletClient({
        account,
        chain: qdayAevum,
        transport: custom(eth),
      });
      const pub = getPublicClient();

      const approveHash = await wallet.writeContract({
        address: TUSD8_ADDRESS,
        abi: TUSD8_ABI,
        functionName: "approve",
        args: [TIPPINGPOINT_ADDRESS, bondUnits],
      });
      await pub.waitForTransactionReceipt({ hash: approveHash });

      setBusy("Step 2/2: Creating campaign on QDay Aevum...");
      const createHash = await wallet.writeContract({
        address: TIPPINGPOINT_ADDRESS,
        abi: TIPPINGPOINT_ABI,
        functionName: "createCampaign",
        args: [account, goalUnits, maxCapUnits, BigInt(deadlineSec), JSON.stringify(metaObj)],
      });
      await pub.waitForTransactionReceipt({ hash: createHash });

      setShowCreate(false);
      setBanner({
        type: "ok",
        text: "Campaign launched live on QDay Aevum Testnet!",
        tx: createHash,
      });
      await loadLiveState();
      await refreshWalletBalances(account);
    } catch (err) {
      setBanner({ type: "err", text: err instanceof Error ? err.message : "Create failed" });
    } finally {
      setBusy(null);
    }
  };

  const handleSignPledge = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCampaign) return;
    const amountUnits = parseUnits(pledgeAmount || "1", 6);

    if (mode === "sandbox") {
      const backerAddr = (account ??
        `0x${Math.floor(Math.random() * 1e16)
          .toString(16)
          .padStart(40, "a")}`) as Address;
      const newPledge: PledgeView = {
        id: `sb-${Date.now()}`,
        campaignId: selectedCampaign.id,
        backer: backerAddr,
        amount: amountUnits,
        validAfter: 0n,
        validBefore: BigInt(selectedCampaign.deadline + 3600),
        nonce: `0x${Date.now().toString(16).padStart(64, "0")}` as Hex,
        v: 27,
        r: "0x1111111111111111111111111111111111111111111111111111111111111111",
        s: "0x2222222222222222222222222222222222222222222222222222222222222222",
        isAgent: false,
        label: pledgeLabel || "You (Zero-Gas Signer)",
        currentBalance: amountUnits + 3_000_000n,
        nonceUsedOrRevoked: false,
        isSolvent: true,
      };
      setPledgesByCampaign({
        ...pledgesByCampaign,
        [selectedCampaign.id]: [...selectedPledges, newPledge],
      });
      setPledgeLabel("");
      setBanner({
        type: "ok",
        text: `[Sandbox] Signed ${pledgeAmount} tUSD8 EIP-3009 pledge (0 tQDAY gas paid; 0 tUSD8 locked!).`,
      });
      return;
    }

    const eth = getEthereum();
    if (!eth || !account || !TIPPINGPOINT_ADDRESS) {
      setBanner({ type: "err", text: "Connect wallet first to sign your gasless EIP-3009 pledge." });
      return;
    }

    try {
      setBusy("Waiting for zero-gas EIP-712 pledge signature...");
      const wallet = createWalletClient({
        account,
        chain: qdayAevum,
        transport: custom(eth),
      });

      const nonce = computePledgeNonce(
        TIPPINGPOINT_ADDRESS,
        BigInt(selectedCampaign.id),
        account,
        amountUnits
      );
      const validAfter = 0n;
      const validBefore = BigInt(selectedCampaign.deadline + 3600);

      const sig = await wallet.signTypedData({
        account,
        domain: TUSD8_EIP712_DOMAIN,
        types: RECEIVE_WITH_AUTHORIZATION_TYPES,
        primaryType: "ReceiveWithAuthorization",
        message: {
          from: account,
          to: TIPPINGPOINT_ADDRESS,
          value: amountUnits,
          validAfter,
          validBefore,
          nonce,
        },
      });

      const { v, r, s, yParity } = hexToSignature(sig);
      const vNum = v !== undefined ? Number(v) : (yParity === 0 ? 27 : 28);
      const res = await fetch("/api/pledges", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          campaignId: selectedCampaign.id,
          backer: account,
          amount: amountUnits.toString(),
          validAfter: validAfter.toString(),
          validBefore: validBefore.toString(),
          nonce,
          v: vNum,
          r,
          s,
          isAgent: false,
          label: pledgeLabel || shortAddr(account),
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to store pledge");

      setPledgeLabel("");
      setBanner({
        type: "ok",
        text: `Signed ${pledgeAmount} tUSD8 zero-lockup pledge! Your wallet balance is still untouched.`,
      });
      await loadLiveState();
    } catch (err) {
      setBanner({ type: "err", text: err instanceof Error ? err.message : "Signing failed" });
    } finally {
      setBusy(null);
    }
  };

  const handleRevokePledge = async (p: PledgeView) => {
    if (mode === "sandbox") {
      setPledgesByCampaign({
        ...pledgesByCampaign,
        [p.campaignId]: selectedPledges.map((item) =>
          item.id === p.id ? { ...item, nonceUsedOrRevoked: true, isSolvent: false } : item
        ),
      });
      setBanner({
        type: "info",
        text: `[Sandbox] Revoked ${p.label ?? shortAddr(p.backer)}'s pledge via EIP-3009 cancelAuthorization.`,
      });
      return;
    }

    const eth = getEthereum();
    if (!eth || !account) return;
    try {
      setBusy("Signing & submitting EIP-3009 cancelAuthorization...");
      const wallet = createWalletClient({
        account,
        chain: qdayAevum,
        transport: custom(eth),
      });
      const sig = await wallet.signTypedData({
        account,
        domain: TUSD8_EIP712_DOMAIN,
        types: CANCEL_AUTHORIZATION_TYPES,
        primaryType: "CancelAuthorization",
        message: { authorizer: account, nonce: p.nonce },
      });
      const { v, r, s, yParity } = hexToSignature(sig);
      const vNum = v !== undefined ? Number(v) : (yParity === 0 ? 27 : 28);
      const txHash = await wallet.writeContract({
        address: TUSD8_ADDRESS,
        abi: TUSD8_ABI,
        functionName: "cancelAuthorization",
        args: [account, p.nonce, vNum, r, s],
      });
      const pub = getPublicClient();
      await pub.waitForTransactionReceipt({ hash: txHash });
      setBanner({ type: "ok", text: "Pledge permanently revoked on-chain!", tx: txHash });
      await loadLiveState();
    } catch (err) {
      setBanner({ type: "err", text: err instanceof Error ? err.message : "Revoke failed" });
    } finally {
      setBusy(null);
    }
  };

  // Sandbox-only helper: simulate a backer draining their wallet before execution
  const handleSimulateFlake = (p: PledgeView) => {
    setPledgesByCampaign({
      ...pledgesByCampaign,
      [p.campaignId]: selectedPledges.map((item) =>
        item.id === p.id ? { ...item, currentBalance: 50_000n, isSolvent: false } : item
      ),
    });
    setBanner({
      type: "info",
      text: `[Sandbox] Simulated wallet drain on ${p.label ?? shortAddr(p.backer)} — live solvency tracker immediately flagged FLAKE!`,
    });
  };

  const handleExecuteSettlement = async () => {
    if (!selectedCampaign) return;

    if (mode === "sandbox") {
      if (metrics.solvent < selectedCampaign.goal) {
        setBanner({
          type: "err",
          text: `[Atomic Revert] GoalNotMet(${formatUnits(metrics.solvent, 6)} < ${formatUnits(
            selectedCampaign.goal,
            6
          )} tUSD8). All pulls rolled back — zero funds moved!`,
        });
        return;
      }

      let settledTotal = 0n;
      let settledNum = 0;
      let skippedNum = 0;

      for (const p of selectedPledges) {
        if (!p.isSolvent || p.nonceUsedOrRevoked) {
          skippedNum++;
          continue;
        }
        if (selectedCampaign.maxCap > 0n && settledTotal + p.amount > selectedCampaign.maxCap) {
          skippedNum++;
          continue;
        }
        settledTotal += p.amount;
        settledNum++;
      }

      setCampaigns(
        campaigns.map((c) =>
          c.id === selectedCampaign.id
            ? { ...c, status: 1, totalSettled: settledTotal, settledCount: settledNum }
            : c
        )
      );
      setBanner({
        type: "ok",
        text: `[Sandbox Atomic Settlement] Settled ${formatUnits(
          settledTotal,
          6
        )} tUSD8 from ${settledNum} solvent backers in 1 tx (${skippedNum} flake/revoked skipped). Creator bond refunded!`,
      });
      return;
    }

    const eth = getEthereum();
    if (!eth || !account || !TIPPINGPOINT_ADDRESS) {
      setBanner({ type: "err", text: "Connect wallet on QDay Aevum Testnet to execute settlement." });
      return;
    }

    try {
      setBusy("Executing atomic EIP-3009 batch settlement on QDay Aevum...");
      const wallet = createWalletClient({
        account,
        chain: qdayAevum,
        transport: custom(eth),
      });
      const pub = getPublicClient();

      const args = selectedPledges.map((p) => ({
        backer: p.backer,
        amount: p.amount,
        validAfter: p.validAfter,
        validBefore: p.validBefore,
        v: p.v,
        r: p.r,
        s: p.s,
      }));

      const txHash = await wallet.writeContract({
        address: TIPPINGPOINT_ADDRESS,
        abi: TIPPINGPOINT_ABI,
        functionName: "executeCampaign",
        args: [BigInt(selectedCampaign.id), args],
      });
      await pub.waitForTransactionReceipt({ hash: txHash });

      setBanner({
        type: "ok",
        text: "Tipping point cleared! All solvent pledges settled atomically in 1 Aevum transaction.",
        tx: txHash,
      });
      await loadLiveState();
      await refreshWalletBalances(account);
    } catch (err) {
      setBanner({
        type: "err",
        text: err instanceof Error ? err.message : "Settlement reverted (GoalNotMet or expired)",
      });
    } finally {
      setBusy(null);
    }
  };

  // -------------------------------------------------------------------------
  // Render
  // -------------------------------------------------------------------------

  const goalNum = selectedCampaign ? Number(formatUnits(selectedCampaign.goal, 6)) : 1;
  const grossPct = selectedCampaign
    ? Math.min(100, (Number(formatUnits(metrics.gross, 6)) / Math.max(goalNum, 0.0001)) * 100)
    : 0;
  const solventPct = selectedCampaign
    ? Math.min(100, (Number(formatUnits(metrics.solvent, 6)) / Math.max(goalNum, 0.0001)) * 100)
    : 0;

  return (
    <div className="min-h-screen bg-[#090d16] text-slate-100">
      {/* Top Navigation */}
      <header className="border-b border-slate-800/80 bg-[#0d1322]/90 backdrop-blur sticky top-0 z-30">
        <div className="max-w-6xl mx-auto px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="h-9 w-9 rounded-xl bg-emerald-500/15 border border-emerald-500/40 flex items-center justify-center text-emerald-400">
              <Zap className="h-5 w-5" />
            </div>
            <div>
              <h1 className="font-bold text-lg tracking-tight flex items-center gap-2">
                TippingPoint
                <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                  Zero-Lockup EIP-3009
                </span>
              </h1>
              <p className="text-xs text-slate-400">
                Conditional Crowdfunding & Group-Buying on QDay Aevum (Chain 44005)
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {/* Live vs Sandbox Switcher */}
            <div className="flex rounded-lg bg-slate-900 border border-slate-800 p-0.5 text-xs">
              <button
                onClick={() => setMode("live")}
                disabled={!hasContract}
                title={hasContract ? "Use deployed Aevum Testnet contract" : "Set NEXT_PUBLIC_TIPPINGPOINT_ADDRESS in .env.local"}
                className={`px-2.5 py-1 rounded-md transition ${
                  mode === "live"
                    ? "bg-emerald-600 text-white font-medium"
                    : "text-slate-400 hover:text-white disabled:opacity-40"
                }`}
              >
                Aevum Testnet
              </button>
              <button
                onClick={() => setMode("sandbox")}
                className={`px-2.5 py-1 rounded-md transition ${
                  mode === "sandbox"
                    ? "bg-indigo-600 text-white font-medium"
                    : "text-slate-400 hover:text-white"
                }`}
              >
                Demo Sandbox
              </button>
            </div>

            {account ? (
              <div className="flex items-center gap-2">
                {chainId !== AEVUM_CHAIN_ID && (
                  <button
                    onClick={switchToAevum}
                    className="px-3 py-1.5 rounded-lg bg-amber-500/20 border border-amber-500/40 text-amber-300 text-xs font-medium hover:bg-amber-500/30"
                  >
                    Switch to Aevum (44005)
                  </button>
                )}
                <div className="px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-xs flex items-center gap-2">
                  <span className="h-2 w-2 rounded-full bg-emerald-400" />
                  <span className="font-mono">{shortAddr(account)}</span>
                  <span className="text-slate-500">|</span>
                  <span className="text-emerald-300 font-semibold">
                    {Number(formatUnits(tusd8Bal, 6)).toFixed(2)} tUSD8
                  </span>
                  <span className="text-slate-500">|</span>
                  <span className="text-slate-400">
                    {Number(formatUnits(tqdayBal, 18)).toFixed(3)} tQDAY
                  </span>
                </div>
              </div>
            ) : (
              <button
                onClick={connectWallet}
                className="px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold flex items-center gap-1.5 transition"
              >
                <Wallet className="h-3.5 w-3.5" />
                Connect Wallet
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-4 py-6 space-y-6">
        {/* Status Banner */}
        {banner && (
          <div
            className={`rounded-xl px-4 py-3 border text-sm flex items-center justify-between gap-3 ${
              banner.type === "ok"
                ? "bg-emerald-500/10 border-emerald-500/40 text-emerald-200"
                : banner.type === "err"
                ? "bg-rose-500/10 border-rose-500/40 text-rose-200"
                : "bg-indigo-500/10 border-indigo-500/40 text-indigo-200"
            }`}
          >
            <div className="flex items-center gap-2">
              {banner.type === "ok" ? (
                <CheckCircle2 className="h-4 w-4 shrink-0" />
              ) : (
                <AlertTriangle className="h-4 w-4 shrink-0" />
              )}
              <span>{banner.text}</span>
              {banner.tx && (
                <a
                  href={explorerTxUrl(banner.tx)}
                  target="_blank"
                  rel="noreferrer"
                  className="underline inline-flex items-center gap-1 font-mono text-xs ml-2"
                >
                  Explorer <ExternalLink className="h-3 w-3" />
                </a>
              )}
            </div>
            <button onClick={() => setBanner(null)} className="text-xs opacity-70 hover:opacity-100">
              Dismiss
            </button>
          </div>
        )}

        {busy && (
          <div className="rounded-xl px-4 py-2.5 bg-slate-900 border border-slate-700 text-xs text-slate-300 flex items-center gap-2">
            <RefreshCw className="h-3.5 w-3.5 animate-spin text-emerald-400" />
            {busy}
          </div>
        )}

        {/* Value Proposition Strip */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div className="rounded-xl bg-slate-900/70 border border-slate-800 p-4">
            <div className="flex items-center gap-2 text-emerald-400 text-xs font-semibold uppercase tracking-wider">
              <ShieldCheck className="h-4 w-4" /> Zero Escrow Lockup
            </div>
            <p className="text-xs text-slate-300 mt-1.5">
              Backers sign off-chain EIP-3009 pledges with <strong>0 tQDAY gas</strong>. Your{" "}
              <code className="text-emerald-300">tUSD8</code> stays in your own wallet until settlement.
            </p>
          </div>
          <div className="rounded-xl bg-slate-900/70 border border-slate-800 p-4">
            <div className="flex items-center gap-2 text-indigo-400 text-xs font-semibold uppercase tracking-wider">
              <Flame className="h-4 w-4" /> Flake-Proof Atomic Pull
            </div>
            <p className="text-xs text-slate-300 mt-1.5">
              Live on-chain solvency checks flag drained or revoked wallets.{" "}
              <code className="text-indigo-300">try/catch</code> skips flakes; reverts atomically if short of goal.
            </p>
          </div>
          <div className="rounded-xl bg-slate-900/70 border border-slate-800 p-4">
            <div className="flex items-center gap-2 text-cyan-400 text-xs font-semibold uppercase tracking-wider">
              <Bot className="h-4 w-4" /> Human + AI Co-Funding
            </div>
            <p className="text-xs text-slate-300 mt-1.5">
              Autonomous AI agents join the exact same assurance pools via signed JSON payloads with strict spend caps.
            </p>
          </div>
        </div>

        {/* Main 2-Column Workspace */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left Column: Campaign Directory */}
          <section className="lg:col-span-4 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-400">
                Active Pools ({campaigns.length})
              </h2>
              <div className="flex items-center gap-2">
                {mode === "live" && (
                  <button
                    onClick={loadLiveState}
                    className="p-1.5 rounded-lg bg-slate-900 border border-slate-800 hover:border-slate-600 text-slate-300"
                    title="Refresh from Aevum RPC"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                  </button>
                )}
                <button
                  onClick={() => setShowCreate(!showCreate)}
                  className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold flex items-center gap-1"
                >
                  <Plus className="h-3.5 w-3.5" /> Launch Pool
                </button>
              </div>
            </div>

            {showCreate && (
              <form
                onSubmit={handleCreateCampaign}
                className="rounded-xl bg-slate-900 border border-emerald-500/40 p-4 space-y-3"
              >
                <div className="text-xs font-semibold text-emerald-300">New Zero-Lockup Campaign</div>
                <input
                  required
                  placeholder="Campaign title (e.g., Open Dataset Pool)"
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  className="w-full rounded-lg bg-slate-950 border border-slate-800 px-3 py-2 text-xs"
                />
                <input
                  placeholder="Category (Public Goods, Group Buy, AI Pool)"
                  value={newCategory}
                  onChange={(e) => setNewCategory(e.target.value)}
                  className="w-full rounded-lg bg-slate-950 border border-slate-800 px-3 py-2 text-xs"
                />
                <textarea
                  rows={2}
                  placeholder="Short description..."
                  value={newDesc}
                  onChange={(e) => setNewDesc(e.target.value)}
                  className="w-full rounded-lg bg-slate-950 border border-slate-800 px-3 py-2 text-xs"
                />
                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="text-[10px] text-slate-400">Goal (tUSD8)</label>
                    <input
                      type="number"
                      step="0.01"
                      min="0.1"
                      value={newGoal}
                      onChange={(e) => setNewGoal(e.target.value)}
                      className="w-full rounded-lg bg-slate-950 border border-slate-800 px-2.5 py-1.5 text-xs"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] text-slate-400">Max Cap</label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={newMaxCap}
                      onChange={(e) => setNewMaxCap(e.target.value)}
                      className="w-full rounded-lg bg-slate-950 border border-slate-800 px-2.5 py-1.5 text-xs"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] text-slate-400">Days</label>
                    <input
                      type="number"
                      min="1"
                      max="30"
                      value={newDays}
                      onChange={(e) => setNewDays(e.target.value)}
                      className="w-full rounded-lg bg-slate-950 border border-slate-800 px-2.5 py-1.5 text-xs"
                    />
                  </div>
                </div>
                <p className="text-[11px] text-slate-400">
                  Refundable 5% anti-spam bond:{" "}
                  <strong className="text-emerald-300">
                    {(Number(newGoal || 0) * 0.05).toFixed(3)} tUSD8
                  </strong>
                </p>
                <button
                  type="submit"
                  className="w-full py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold"
                >
                  Create Campaign
                </button>
              </form>
            )}

            <div className="space-y-2.5">
              {campaigns.map((c) => {
                const isSelected = selectedCampaign?.id === c.id;
                return (
                  <button
                    key={c.id}
                    onClick={() => setSelectedId(c.id)}
                    className={`w-full text-left rounded-xl p-4 border transition ${
                      isSelected
                        ? "bg-slate-900 border-emerald-500/60 shadow-lg shadow-emerald-950/30"
                        : "bg-slate-900/50 border-slate-800 hover:border-slate-700"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-medium px-2 py-0.5 rounded bg-slate-800 text-slate-300">
                        {c.meta.category}
                      </span>
                      <span
                        className={`text-[11px] font-semibold px-2 py-0.5 rounded-full ${
                          c.status === 1
                            ? "bg-emerald-500/20 text-emerald-300"
                            : c.status === 2
                            ? "bg-rose-500/20 text-rose-300"
                            : "bg-indigo-500/20 text-indigo-300"
                        }`}
                      >
                        {c.status === 1 ? "Settled" : c.status === 2 ? "Cancelled" : "Open"}
                      </span>
                    </div>
                    <h3 className="font-semibold text-sm mt-2">{c.meta.title}</h3>
                    <div className="flex items-center justify-between text-xs text-slate-400 mt-2">
                      <span>Goal: {formatUnits(c.goal, 6)} tUSD8</span>
                      <span>Pool #{c.id}</span>
                    </div>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Right Column: Selected Campaign Live Solvency & Execution */}
          <section className="lg:col-span-8">
            {selectedCampaign ? (
              <div className="rounded-2xl bg-slate-900/80 border border-slate-800 p-6 space-y-6">
                {/* Header */}
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <div className="flex items-center gap-2 text-xs text-slate-400">
                      <span>Pool #{selectedCampaign.id}</span>
                      <span>•</span>
                      <span>Creator: {shortAddr(selectedCampaign.creator)}</span>
                      <span>•</span>
                      <span>Bond: {formatUnits(selectedCampaign.bondAmount, 6)} tUSD8</span>
                    </div>
                    <h2 className="text-xl font-bold mt-1">{selectedCampaign.meta.title}</h2>
                    <p className="text-sm text-slate-300 mt-1.5">{selectedCampaign.meta.description}</p>
                  </div>
                </div>

                {/* Dual Progress Bar: Gross Pledged vs. Live Solvent Backed Liquidity */}
                <div className="rounded-xl bg-slate-950 border border-slate-800 p-4 space-y-3">
                  <div className="flex flex-wrap items-end justify-between gap-2">
                    <div>
                      <div className="text-xs text-slate-400">Live Solvent Backed Liquidity</div>
                      <div className="text-2xl font-bold text-emerald-400">
                        {formatUnits(
                          selectedCampaign.status === 1 ? selectedCampaign.totalSettled : metrics.solvent,
                          6
                        )}{" "}
                        <span className="text-sm font-normal text-slate-400">
                          / {formatUnits(selectedCampaign.goal, 6)} tUSD8 goal
                        </span>
                      </div>
                    </div>
                    <div className="text-right text-xs">
                      <div className="text-slate-400">
                        Gross Signed: <strong className="text-slate-200">{formatUnits(metrics.gross, 6)} tUSD8</strong>
                      </div>
                      {selectedCampaign.maxCap > 0n && (
                        <div className="text-slate-500">
                          Over-subscription Cap: {formatUnits(selectedCampaign.maxCap, 6)} tUSD8
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Layered Bar */}
                  <div className="h-3.5 w-full rounded-full bg-slate-800 overflow-hidden relative">
                    <div
                      className="h-full bg-slate-600/60 absolute left-0 top-0 transition-all duration-300"
                      style={{ width: `${grossPct}%` }}
                      title="Gross Signed Pledges"
                    />
                    <div
                      className="h-full bg-gradient-to-r from-emerald-500 to-cyan-400 absolute left-0 top-0 transition-all duration-300"
                      style={{ width: `${selectedCampaign.status === 1 ? 100 : solventPct}%` }}
                      title="Verified Solvent Liquidity"
                    />
                  </div>

                  <div className="flex flex-wrap items-center justify-between text-[11px] text-slate-400 gap-2">
                    <div className="flex items-center gap-3">
                      <span className="inline-flex items-center gap-1">
                        <span className="h-2 w-2 rounded-full bg-emerald-400" /> Solvent Backed
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <span className="h-2 w-2 rounded-full bg-slate-500" /> Insolvent / Revoked Gap
                      </span>
                    </div>
                    <div>
                      {metrics.flakeCount > 0 && (
                        <span className="text-amber-300 mr-3">⚠ {metrics.flakeCount} Flake(s) Auto-Skipped</span>
                      )}
                      {metrics.revokedCount > 0 && (
                        <span className="text-rose-300">✕ {metrics.revokedCount} Revoked</span>
                      )}
                    </div>
                  </div>
                </div>

                {/* Action Bar: Gasless Pledge + Permissionless Execute */}
                {selectedCampaign.status === 0 && (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <form
                      onSubmit={handleSignPledge}
                      className="rounded-xl bg-slate-950/70 border border-slate-800 p-4 space-y-3"
                    >
                      <div className="text-xs font-semibold text-emerald-300 flex items-center gap-1.5">
                        <Sparkles className="h-3.5 w-3.5" /> Sign Zero-Gas Pledge (0 tQDAY Needed)
                      </div>
                      <div className="flex gap-2">
                        <input
                          type="number"
                          step="0.01"
                          min="0.01"
                          required
                          value={pledgeAmount}
                          onChange={(e) => setPledgeAmount(e.target.value)}
                          placeholder="Amount (tUSD8)"
                          className="w-1/2 rounded-lg bg-slate-900 border border-slate-700 px-3 py-2 text-xs"
                        />
                        <input
                          value={pledgeLabel}
                          onChange={(e) => setPledgeLabel(e.target.value)}
                          placeholder="Display tag (optional)"
                          className="w-1/2 rounded-lg bg-slate-900 border border-slate-700 px-3 py-2 text-xs"
                        />
                      </div>
                      <button
                        type="submit"
                        className="w-full py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold transition"
                      >
                        Sign EIP-3009 Pledge (Funds Stay in Wallet)
                      </button>
                    </form>

                    <div className="rounded-xl bg-slate-950/70 border border-slate-800 p-4 flex flex-col justify-between space-y-3">
                      <div>
                        <div className="text-xs font-semibold text-cyan-300 flex items-center gap-1.5">
                          <Zap className="h-3.5 w-3.5" /> Permissionless Atomic Settlement
                        </div>
                        <p className="text-[11px] text-slate-400 mt-1">
                          {metrics.ready
                            ? "Tipping point cleared! Anyone can execute batch settlement in 1 Aevum transaction."
                            : "Below 100% solvent goal. Clicking Execute tests the contract's atomic GoalNotMet revert."}
                        </p>
                      </div>
                      <button
                        onClick={handleExecuteSettlement}
                        className={`w-full py-2.5 rounded-lg text-xs font-semibold transition ${
                          metrics.ready
                            ? "bg-gradient-to-r from-emerald-500 to-cyan-500 text-slate-950 hover:opacity-95"
                            : "bg-slate-800 text-slate-300 hover:bg-slate-700"
                        }`}
                      >
                        {metrics.ready
                          ? "⚡ Execute Tipping Point (1-Tx Atomic Settle)"
                          : "Test Atomic Revert (Goal Not Yet Met)"}
                      </button>
                    </div>
                  </div>
                )}

                {/* Live Backer Solvency Ledger */}
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                      Signed Pledges & Live Solvency Ledger ({selectedPledges.length})
                    </h3>
                    {mode === "sandbox" && (
                      <span className="text-[11px] text-indigo-300">
                        Tip: Click &quot;Simulate Flake&quot; on any row to watch live insolvency detection!
                      </span>
                    )}
                  </div>

                  {selectedPledges.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-slate-800 p-6 text-center text-xs text-slate-500">
                      No pledges yet. Sign the first zero-lockup EIP-3009 pledge above or run{" "}
                      <code className="text-slate-300">npm run pledge</code> from <code>/agent</code>.
                    </div>
                  ) : (
                    <div className="divide-y divide-slate-800/80 rounded-xl border border-slate-800 bg-slate-950/60 overflow-hidden">
                      {selectedPledges.map((p) => {
                        const statusBadge = p.nonceUsedOrRevoked
                          ? { label: "REVOKED", cls: "bg-rose-500/20 text-rose-300 border-rose-500/30" }
                          : p.isSolvent
                          ? { label: "SOLVENT", cls: "bg-emerald-500/20 text-emerald-300 border-emerald-500/30" }
                          : { label: "INSOLVENT (FLAKE)", cls: "bg-amber-500/20 text-amber-300 border-amber-500/30" };

                        return (
                          <div
                            key={p.id}
                            className="px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs"
                          >
                            <div className="flex items-center gap-3">
                              <div
                                className={`h-8 w-8 rounded-lg flex items-center justify-center ${
                                  p.isAgent
                                    ? "bg-cyan-500/15 text-cyan-300 border border-cyan-500/30"
                                    : "bg-slate-800 text-slate-300"
                                }`}
                              >
                                {p.isAgent ? <Bot className="h-4 w-4" /> : <User className="h-4 w-4" />}
                              </div>
                              <div>
                                <div className="font-medium flex items-center gap-2">
                                  <span>{p.label || shortAddr(p.backer)}</span>
                                  {p.isAgent && (
                                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-cyan-500/20 text-cyan-300">
                                      AI Agent
                                    </span>
                                  )}
                                </div>
                                <div className="text-[11px] text-slate-500 font-mono">
                                  {shortAddr(p.backer)} • Live Bal: {formatUnits(p.currentBalance, 6)} tUSD8
                                </div>
                              </div>
                            </div>

                            <div className="flex items-center gap-2.5">
                              <span className="font-semibold text-slate-100">
                                {formatUnits(p.amount, 6)} tUSD8
                              </span>
                              <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${statusBadge.cls}`}>
                                {statusBadge.label}
                              </span>

                              {selectedCampaign.status === 0 && !p.nonceUsedOrRevoked && (
                                <>
                                  {mode === "sandbox" && p.isSolvent && (
                                    <button
                                      onClick={() => handleSimulateFlake(p)}
                                      className="px-2 py-1 rounded bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 text-[11px]"
                                      title="Simulate backer draining their wallet before settlement"
                                    >
                                      Simulate Flake
                                    </button>
                                  )}
                                  {(mode === "sandbox" ||
                                    account?.toLowerCase() === p.backer.toLowerCase()) && (
                                    <button
                                      onClick={() => handleRevokePledge(p)}
                                      className="px-2 py-1 rounded bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 text-[11px] inline-flex items-center gap-1"
                                      title="Revoke EIP-3009 authorization on-chain"
                                    >
                                      <Undo2 className="h-3 w-3" /> Revoke
                                    </button>
                                  )}
                                </>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <div className="rounded-2xl bg-slate-900/60 border border-slate-800 p-12 text-center text-sm text-slate-400">
                No campaigns found on this deployment yet. Click <strong>Launch Pool</strong> to create Campaign #1!
              </div>
            )}
          </section>
        </div>

        {/* Footer Network Specs */}
        <footer className="border-t border-slate-800/80 pt-4 pb-8 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
          <div>
            QDay Aevum Testnet (Chain <code>{AEVUM_CHAIN_ID}</code>) • tUSD8:{" "}
            <a
              href={explorerAddressUrl(TUSD8_ADDRESS)}
              target="_blank"
              rel="noreferrer"
              className="font-mono text-slate-400 hover:text-emerald-300 underline"
            >
              {shortAddr(TUSD8_ADDRESS)}
            </a>
          </div>
          <div>
            Contract:{" "}
            {TIPPINGPOINT_ADDRESS ? (
              <a
                href={explorerAddressUrl(TIPPINGPOINT_ADDRESS)}
                target="_blank"
                rel="noreferrer"
                className="font-mono text-emerald-400 underline"
              >
                {shortAddr(TIPPINGPOINT_ADDRESS)}
              </a>
            ) : (
              <span className="text-amber-400">Demo Sandbox (deploy & set NEXT_PUBLIC_TIPPINGPOINT_ADDRESS)</span>
            )}
          </div>
        </footer>
      </main>
    </div>
  );
}
