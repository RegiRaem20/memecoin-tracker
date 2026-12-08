import type { HoldersSummary, MarketData, MintInfo, Phase, Protocol, RuleResult, Verdict } from "./types.ts";

export interface VetoInput {
  protocol: Protocol;
  phase: Phase;
  market: MarketData | null;
  mint: MintInfo | null;
  holders: HoldersSummary | null;
}

const short = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`;

/** Vetos del vault (MOC Reglas de veredicto y entrada): un solo fallo = Desaprueba. */
export function evaluateVetos(i: VetoInput): RuleResult[] {
  const r: RuleResult[] = [];
  const add = (id: string, name: string, status: RuleResult["status"], motivo: string) =>
    r.push({ id, name, veto: true, status, motivo });

  // R01 protocolo
  if (i.protocol === "otro") add("R01", "Protocolo Pump.fun o Bonk", "falla", "No se ha lanzado en Pump.fun ni en Bonk.");
  else add("R01", "Protocolo Pump.fun o Bonk", "pasa", i.protocol === "pumpfun" ? "Lanzado en Pump.fun." : "Lanzado en Bonk (LetsBonk).");

  // R02 / R03 authorities
  if (!i.mint) {
    add("R02", "Mint authority revocada", "sin_dato", "No se pudo leer la cuenta del token.");
    add("R03", "Freeze authority revocada", "sin_dato", "No se pudo leer la cuenta del token.");
  } else {
    add("R02", "Mint authority revocada", i.mint.mintAuthority ? "falla" : "pasa",
      i.mint.mintAuthority ? `Alguien puede crear más tokens (${short(i.mint.mintAuthority)}).` : "Nadie puede crear más tokens.");
    add("R03", "Freeze authority revocada", i.mint.freezeAuthority ? "falla" : "pasa",
      i.mint.freezeAuthority ? `Alguien puede congelar wallets (${short(i.mint.freezeAuthority)}).` : "Nadie puede congelar wallets.");
  }

  // R04 liquidez quemada o bloqueada
  if (i.phase === "curva") {
    add("R04", "Liquidez quemada o bloqueada", "no_aplica", "Aún en bonding curve: todavía no existe pool de liquidez.");
  } else if (i.phase === "migrada" && i.protocol !== "otro") {
    add("R04", "Liquidez quemada o bloqueada", "pasa",
      "Migrada desde Pump.fun/Bonk: el protocolo la quema por diseño (según el vault). Verificación on-chain pendiente para la fase 2.");
  } else {
    add("R04", "Liquidez quemada o bloqueada", "sin_dato", "No se puede saber dónde está la liquidez.");
  }

  // R05 honeypot / impuestos de venta
  const reasons: string[] = [];
  if (i.mint?.transferFeeBps) reasons.push(`impuesto del ${(i.mint.transferFeeBps / 100).toFixed(2)}% en cada transferencia`);
  if (i.mint?.riskyExtensions.length) reasons.push(`extensiones peligrosas: ${i.mint.riskyExtensions.join(", ")}`);
  const buys = i.market?.buys24h ?? null;
  const sells = i.market?.sells24h ?? null;
  if (buys !== null && sells === 0 && buys >= 20) reasons.push(`${buys} compras y ninguna venta en 24 h`);
  if (reasons.length) add("R05", "Se puede vender sin impuestos", "falla", `Posible honeypot: ${reasons.join("; ")}.`);
  else if (!i.mint) add("R05", "Se puede vender sin impuestos", "sin_dato", "No se pudo leer la cuenta del token.");
  else add("R05", "Se puede vender sin impuestos", "pasa",
    sells ? `Sin impuestos de transferencia y ${sells} ventas reales en 24 h.` : "Sin impuestos de transferencia.");

  // R26 mínimo de 20 holders
  if (!i.holders) add("R26", "Mínimo de 20 holders", "sin_dato", "No se pudo leer la lista de holders.");
  else add("R26", "Mínimo de 20 holders", i.holders.holderCount >= 20 ? "pasa" : "falla",
    `${i.holders.holderCount} holders (sin contar pools ni la bonding curve).`);

  return r;
}

export function verdictFrom(rules: RuleResult[]): Verdict {
  const vetos = rules.filter((x) => x.veto);
  if (vetos.some((x) => x.status === "falla")) return "desaprueba";
  if (vetos.some((x) => x.status === "sin_dato")) return "incompleto";
  return "pasa_vetos";
}
