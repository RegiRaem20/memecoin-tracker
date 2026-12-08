# memecoin-tracker

App web privada para seguir memecoins de Solana (Pump.fun y Bonk) con las reglas del vault de Mike.
Solo analiza: no compra ni vende y nunca pide claves de wallet.

- **Web:** React + Vite, alojada en Vercel (plan Hobby).
- **Base de datos y login:** Supabase (plan Free), con acceso restringido al dueño (`app_owner`).
- **Análisis:** función de Supabase `analyze-token` (Deno) con datos de Helius (on-chain) y DexScreener (mercado).

Puesta en marcha paso a paso: [docs/SETUP.md](docs/SETUP.md).

## Fase 1 (esta versión)

Pegar un contrato → ficha con mercado, holders reales (sin pools ni bonding curve), top 10, authorities, protocolo, fase y los vetos R01–R05 y R26.
Cada análisis guarda una foto y suma los créditos de Helius gastados.

## Desarrollo

```bash
npm install
npm test        # reglas y lectura de datos
npm run build
```

La lógica de análisis vive en `supabase/functions/_shared/` sin dependencias externas, para poder probarla en Node y ejecutarla en Deno.
