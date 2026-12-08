import { describe, expect, it } from "vitest";
import { base58Encode, isSolanaAddress } from "../supabase/functions/_shared/base58.ts";
import { parsePairs } from "../supabase/functions/_shared/dexscreener.ts";
import { classifyAccountOwner, parseMintAccount, SYSTEM_PROGRAM, TOKEN_2022_PROGRAM, TOKEN_PROGRAM } from "../supabase/functions/_shared/helius.ts";
import { aggregateByOwner, decodeOwnerAndAmount, summarizeHolders } from "../supabase/functions/_shared/holders.ts";
import { detectPhase, detectProtocol } from "../supabase/functions/_shared/protocol.ts";
import { evaluateVetos, verdictFrom } from "../supabase/functions/_shared/rules.ts";
import type { HoldersSummary, MarketData, MintInfo } from "../supabase/functions/_shared/types.ts";


describe("base58", () => {
  it("codifica vectores conocidos", () => {
    expect(base58Encode(new TextEncoder().encode("Hello World!"))).toBe("2NEpo7TZRRrLZSi2U");
    expect(base58Encode(new Uint8Array(32))).toBe(SYSTEM_PROGRAM);
  });
  it("reconoce direcciones de Solana", () => {
    expect(isSolanaAddress(TOKEN_PROGRAM)).toBe(true);
    expect(isSolanaAddress("0xabc")).toBe(false);
    expect(isSolanaAddress("hola")).toBe(false);
  });
});

describe("protocolo y fase", () => {
  it("detecta Pump.fun y Bonk por la dirección", () => {
    expect(detectProtocol("abcpump", [])).toBe("pumpfun");
    expect(detectProtocol("abcbonk", [])).toBe("bonk");
    expect(detectProtocol("abcxyz", ["launchlab"])).toBe("bonk");
    expect(detectProtocol("abcxyz", ["orca"])).toBe("otro");
  });
  it("detecta la fase por el DEX", () => {
    expect(detectPhase(["pumpfun"])).toBe("curva");
    expect(detectPhase(["pumpfun", "pumpswap"])).toBe("migrada");
    expect(detectPhase([])).toBe("desconocida");
  });
});

describe("DexScreener", () => {
  it("elige el par con más liquidez", () => {
    const m = parsePairs([
      { pairAddress: "A", dexId: "pumpfun", liquidity: { usd: 100 }, marketCap: 9000 },
      { pairAddress: "B", dexId: "pumpswap", liquidity: { usd: 8000 }, marketCap: 30000, priceUsd: "0.00003",
        volume: { h24: 50000 }, txns: { h24: { buys: 300, sells: 250 } }, pairCreatedAt: 1, baseToken: { name: "Gato", symbol: "GATO" } },
    ])!;
    expect(m.pairAddress).toBe("B");
    expect(m.priceUsd).toBeCloseTo(0.00003);
    expect(m.allDexIds.sort()).toEqual(["pumpfun", "pumpswap"]);
    expect(m.sells24h).toBe(250);
  });
  it("devuelve null sin pares", () => {
    expect(parsePairs([])).toBeNull();
  });
});

describe("cuenta del token", () => {
  it("lee authorities y supply", () => {
    const info = parseMintAccount({
      owner: TOKEN_PROGRAM,
      data: { parsed: { type: "mint", info: { decimals: 6, supply: "1000000000000000", mintAuthority: null, freezeAuthority: null } } },
    })!;
    expect(info.supply).toBe(1_000_000_000);
    expect(info.mintAuthority).toBeNull();
    expect(info.isToken2022).toBe(false);
  });
  it("detecta impuestos y extensiones peligrosas en Token-2022", () => {
    const info = parseMintAccount({
      owner: TOKEN_2022_PROGRAM,
      data: { parsed: { type: "mint", info: { decimals: 6, supply: "1", extensions: [
        { extension: "transferFeeConfig", state: { newerTransferFee: { transferFeeBasisPoints: 500 } } },
        { extension: "permanentDelegate", state: { delegate: "X" } },
        { extension: "metadataPointer", state: {} },
      ] } } },
    })!;
    expect(info.transferFeeBps).toBe(500);
    expect(info.riskyExtensions).toEqual(["permanentDelegate"]);
  });
  it("ignora un delegado permanente vacío", () => {
    const info = parseMintAccount({
      owner: TOKEN_2022_PROGRAM,
      data: { parsed: { type: "mint", info: { decimals: 6, supply: "1", extensions: [{ extension: "permanentDelegate", state: { delegate: null } }] } } },
    })!;
    expect(info.riskyExtensions).toEqual([]);
  });
});

describe("holders", () => {
  it("decodifica dueño y cantidad", () => {
    const bytes = new Uint8Array(40);
    bytes[32] = 0x40; bytes[33] = 0x42; bytes[34] = 0x0f; // 1.000.000 en little-endian
    const b64 = btoa(String.fromCharCode(...bytes));
    expect(decodeOwnerAndAmount(b64, 6)).toEqual({ owner: SYSTEM_PROGRAM, amount: 1 });
  });
  it("agrupa por dueño y quita saldos vacíos", () => {
    expect(aggregateByOwner([{ owner: "a", amount: 1 }, { owner: "b", amount: 5 }, { owner: "a", amount: 2 }, { owner: "c", amount: 0 }]))
      .toEqual([{ owner: "b", amount: 5 }, { owner: "a", amount: 3 }]);
  });
  it("aparta pools del top 10", () => {
    const s = summarizeHolders([{ owner: "pool", amount: 500 }, { owner: "w1", amount: 100 }, { owner: "w2", amount: 50 }], 1000,
      (o) => (o === "pool" ? false : true));
    expect(s.holderCount).toBe(2);
    expect(s.top10Pct).toBeCloseTo(15);
    expect(s.excludedAccounts[0]).toMatchObject({ owner: "pool", pct: 50 });
  });
  it("clasifica cuentas", () => {
    expect(classifyAccountOwner(null)).toBe(true);
    expect(classifyAccountOwner({ owner: SYSTEM_PROGRAM })).toBe(true);
    expect(classifyAccountOwner({ owner: "pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA" })).toBe(false);
  });
});

describe("vetos", () => {
  const market: MarketData = {
    pairAddress: "P", dexId: "pumpswap", allDexIds: ["pumpswap"], priceUsd: 1, marketCapUsd: 30000, liquidityUsd: 9000,
    priceSol: 0.000005, volume24hUsd: 40000, buys24h: 400, sells24h: 300, pairCreatedAt: 0, name: "Gato", symbol: "GATO",
  };
  const mint: MintInfo = { tokenProgram: TOKEN_PROGRAM, isToken2022: false, mintAuthority: null, freezeAuthority: null,
    decimals: 6, supply: 1e9, transferFeeBps: null, riskyExtensions: [] };
  const holders: HoldersSummary = { holderCount: 250, top10Pct: 22, excludedAccounts: [], top: [] };
  const base = { protocol: "pumpfun" as const, phase: "migrada" as const, market, mint, holders };

  it("una moneda limpia pasa los vetos", () => {
    const r = evaluateVetos(base);
    expect(r.map((x) => x.status)).toEqual(["pasa", "pasa", "pasa", "pasa", "pasa", "pasa"]);
    expect(verdictFrom(r)).toBe("pasa_vetos");
  });
  it("mint authority activa desaprueba", () => {
    const r = evaluateVetos({ ...base, mint: { ...mint, mintAuthority: "AUTH1111111111111111111111111111" } });
    expect(r.find((x) => x.id === "R02")!.status).toBe("falla");
    expect(verdictFrom(r)).toBe("desaprueba");
  });
  it("protocolo distinto desaprueba", () => {
    expect(verdictFrom(evaluateVetos({ ...base, protocol: "otro" }))).toBe("desaprueba");
  });
  it("sin ventas con muchas compras = posible honeypot", () => {
    const r = evaluateVetos({ ...base, market: { ...market, sells24h: 0 } });
    expect(r.find((x) => x.id === "R05")!.status).toBe("falla");
  });
  it("R04 no aplica en bonding curve", () => {
    const r = evaluateVetos({ ...base, phase: "curva" });
    expect(r.find((x) => x.id === "R04")!.status).toBe("no_aplica");
    expect(verdictFrom(r)).toBe("pasa_vetos");
  });
  it("menos de 20 holders desaprueba", () => {
    expect(verdictFrom(evaluateVetos({ ...base, holders: { ...holders, holderCount: 12 } }))).toBe("desaprueba");
  });
  it("sin datos del token queda incompleto", () => {
    expect(verdictFrom(evaluateVetos({ ...base, mint: null }))).toBe("incompleto");
  });
});
