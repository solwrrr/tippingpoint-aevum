import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export interface StoredPledge {
  id: string;
  campaignId: string;
  backer: string;
  amount: string; // base units (6 decimals)
  validAfter: string;
  validBefore: string;
  nonce: string;
  v: number;
  r: string;
  s: string;
  isAgent: boolean;
  label?: string;
  createdAt: number;
}

const STORE_PATH = process.env.VERCEL
  ? path.join(os.tmpdir(), "tippingpoint-pledges.json")
  : path.join(process.cwd(), ".tippingpoint-pledges.json");

const globalStore = globalThis as unknown as { __tpPledges?: StoredPledge[] };

function readAll(): StoredPledge[] {
  try {
    if (fs.existsSync(STORE_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(STORE_PATH, "utf-8"));
      if (Array.isArray(parsed)) {
        globalStore.__tpPledges = parsed;
        return parsed;
      }
    }
  } catch {
    // Fall back to in-memory cache
  }
  return globalStore.__tpPledges ?? [];
}

function writeAll(items: StoredPledge[]): void {
  globalStore.__tpPledges = items;
  try {
    fs.writeFileSync(STORE_PATH, JSON.stringify(items, null, 2), "utf-8");
  } catch {
    // Keep in-memory state if disk write is unavailable
  }
}

export function listPledges(campaignId?: string): StoredPledge[] {
  const all = readAll();
  if (!campaignId) return all;
  return all.filter((p) => p.campaignId === campaignId);
}

export function upsertPledge(pledge: StoredPledge): StoredPledge {
  const all = readAll();
  const existingIdx = all.findIndex(
    (p) =>
      p.campaignId === pledge.campaignId &&
      p.nonce.toLowerCase() === pledge.nonce.toLowerCase()
  );
  if (existingIdx >= 0) {
    all[existingIdx] = pledge;
  } else {
    all.push(pledge);
  }
  writeAll(all);
  return pledge;
}
