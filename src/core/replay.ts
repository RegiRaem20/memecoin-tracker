// Modo repetición: cuenta de práctica aparte (no se guarda) para jugar las velas de una moneda pasada.
export interface ReplayTrade { i: number; side: "compra" | "venta"; sol: number; tokens: number; price: number }
export interface ReplayAccount { sol: number; tokens: number; trades: ReplayTrade[] }

export const FEE = 0.01;
export const newAccount = (sol = 1): ReplayAccount => ({ sol, tokens: 0, trades: [] });

export function rBuy(a: ReplayAccount, frac: number, price: number, i: number): ReplayAccount {
  const sol = a.sol * frac;
  if (sol <= 1e-9 || price <= 0) return a;
  const tokens = (sol * (1 - FEE)) / price;
  return { sol: a.sol - sol, tokens: a.tokens + tokens, trades: [...a.trades, { i, side: "compra", sol, tokens, price }] };
}

export function rSell(a: ReplayAccount, frac: number, price: number, i: number): ReplayAccount {
  const tokens = a.tokens * frac;
  if (tokens <= 0 || price <= 0) return a;
  const sol = tokens * price * (1 - FEE);
  return { sol: a.sol + sol, tokens: a.tokens - tokens, trades: [...a.trades, { i, side: "venta", sol, tokens, price }] };
}

export const equity = (a: ReplayAccount, price: number) => a.sol + a.tokens * price;
