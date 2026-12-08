import { fetchMarket } from "./dexscreener.ts";
import { Helius } from "./helius.ts";
import { summarizeHolders } from "./holders.ts";
import { detectPhase, detectProtocol } from "./protocol.ts";
import { evaluateVetos, verdictFrom } from "./rules.ts";
import type { HoldersSummary, MarketData, MintInfo, Phase, Protocol, RuleResult, Verdict } from "./types.ts";

export interface Analysis {
  mint: string;
  takenAt: string;
  protocol: Protocol;
  phase: Phase;
  market: MarketData | null;
  mintInfo: MintInfo | null;
  holders: HoldersSummary | null;
  rules: RuleResult[];
  verdict: Verdict;
  creditsUsed: number;
  errors: string[];
}

// Cuántos de los mayores dueños se comprueban para saber si son wallets o programas.
const OWNERS_TO_CLASSIFY = 30;

/** Foto completa de una moneda para la fase 1: mercado, token, holders y vetos. */
export async function analyzeToken(mint: string, heliusKey: string): Promise<Analysis> {
  const helius = new Helius(heliusKey);
  const errors: string[] = [];
  const attempt = async <T>(label: string, fn: () => Promise<T>): Promise<T | null> => {
    try {
      return await fn();
    } catch (e) {
      errors.push(`${label}: ${e instanceof Error ? e.message : String(e)}`);
      return null;
    }
  };

  const [market, mintInfo] = await Promise.all([
    attempt("DexScreener", () => fetchMarket(mint)),
    attempt("Cuenta del token", () => helius.mintInfo(mint)),
  ]);

  let holders: HoldersSummary | null = null;
  if (mintInfo) {
    holders = await attempt("Holders", async () => {
      const list = await helius.holders(mint, mintInfo.tokenProgram, mintInfo.decimals);
      const kinds = await helius.classifyOwners(list.slice(0, OWNERS_TO_CLASSIFY).map((h) => h.owner));
      // La dirección del par de DexScreener nunca es un holder real.
      if (market?.pairAddress) kinds.set(market.pairAddress, false);
      return summarizeHolders(list, mintInfo.supply, (o) => kinds.get(o) ?? null);
    });
  }

  const dexIds = market?.allDexIds ?? [];
  const protocol = detectProtocol(mint, dexIds);
  const phase = detectPhase(dexIds);
  const rules = evaluateVetos({ protocol, phase, market, mint: mintInfo, holders });

  return {
    mint,
    takenAt: new Date().toISOString(),
    protocol,
    phase,
    market,
    mintInfo,
    holders,
    rules,
    verdict: verdictFrom(rules),
    creditsUsed: helius.credits,
    errors,
  };
}
