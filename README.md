# memecoin-tracker

Web para seguir memecoins de Solana y practicar trading con dinero ficticio. Solo simula: no compra ni vende de verdad y nunca pide claves de wallet.

## Cómo funciona (versión sin registros)

- **Sin cuentas ni claves.** Los datos de mercado vienen de [DexScreener](https://dexscreener.com) y las velas históricas de [GeckoTerminal](https://www.geckoterminal.com), ambos gratis y sin registro.
- **Todo se guarda en tu navegador** (monedas, historial y práctica). Desde la página de inicio puedes descargar una copia y restaurarla, también en otro dispositivo.
- **Protección de datos:** copia automática cada hora en el propio navegador (IndexedDB, se guardan las 24 últimas y una por día de dos semanas). Si al abrir los datos no se pueden leer, la app no escribe encima: guarda una copia de rescate y te deja volver a una copia. Solo trabaja una pestaña a la vez (las demás quedan en pausa) para que no se pisen.
- **Si una API falla:** cada llamada tiene tiempo máximo y reintentos (ante un 429 espera lo que pida la API). Arriba aparece un aviso mientras dure el problema.
- **Seguimiento:** con la app abierta, cada 15 segundos actualiza el precio de las monedas seguidas y revisa las órdenes de práctica. Guarda un punto del historial cada 5 minutos.
- **Al volver a abrirla:** descarga las velas del tiempo en que estuvo cerrada, completa el gráfico (tramo discontinuo) y ejecuta las órdenes límite o stop que se cruzaron. Lo que no puede recuperar: holders, bundles y datos que no estén en las velas.
- **Práctica:** saldo ficticio en SOL; compras y ventas a mercado al precio del momento, órdenes límite y stop-loss por market cap. Simula un 1% de comisión, 0,0004 SOL de priority fee y bribe, e impacto en precio según la liquidez. Métricas: acierto, múltiplos, drawdown y tamaño medio.

Se publica sola en GitHub Pages con cada cambio en `main` (`.github/workflows/pages.yml`).

## Modo completo (opcional)

`supabase/` contiene una versión con seguimiento 24 h en la nube, holders y vetos (Helius + Supabase). Está aparcada porque necesita registrarse en varios servicios: ver [docs/MODO-COMPLETO.md](docs/MODO-COMPLETO.md).

## Desarrollo

```bash
npm install
npm test        # simulación, órdenes, historial, velas
npm run dev
```

La lógica compartida (simulación de órdenes, lectura de DexScreener) vive en `supabase/functions/_shared/` sin dependencias externas; la de la versión de navegador en `src/core/`.
