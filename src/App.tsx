import { lazy, Suspense, useEffect, useState } from "react";
import { NavLink, Route, Routes, useLocation } from "react-router-dom";
import { useApp } from "./core/AppContext";
import { ago } from "./lib/format";
import Home from "./pages/Home";
const Practice = lazy(() => import("./pages/Practice"));
const Daily = lazy(() => import("./pages/Daily"));
const Library = lazy(() => import("./pages/Library"));
import Ticker from "./ui/Ticker";
const TokenPage = lazy(() => import("./pages/TokenPage"));
const Wallets = lazy(() => import("./pages/Wallets"));
const Multi = lazy(() => import("./pages/Multi"));
const Compare = lazy(() => import("./pages/Compare"));
const Replay = lazy(() => import("./pages/Replay"));
const Narratives = lazy(() => import("./pages/Narratives"));
import { useWalletWatch } from "./core/wallets";
import Toasts from "./ui/Toasts";
import DataGuard from "./ui/DataGuard";
import ApiStatus from "./ui/ApiStatus";

const LINKS: [string, string][] = [
  ["/practica", "Práctica"], ["/diario", "Registro diario"], ["/multi", "Multigráfico"], ["/comparar", "Comparar"],
  ["/narrativas", "Narrativas"], ["/wallets", "Wallets"], ["/repeticion", "Repetición"], ["/biblioteca", "Biblioteca"],
];

export default function App() {
  const { lastRefresh, catchUp, storageError, damaged } = useApp();
  useWalletWatch();
  const [menuOpen, setMenuOpen] = useState(false);
  const { pathname } = useLocation();
  useEffect(() => setMenuOpen(false), [pathname]);
  return (
    <>
      <header className="topbar">
        <NavLink to="/" className="brand">Memecoin Tracker</NavLink>
        <button className="menu-btn" aria-expanded={menuOpen} aria-controls="menu" aria-label={menuOpen ? "Cerrar menú" : "Abrir menú"} onClick={() => setMenuOpen((o) => !o)}>
          {menuOpen ? "✕" : "☰"}
        </button>
        <nav id="menu" className={`nav ${menuOpen ? "open" : ""}`} aria-label="Secciones">
          {LINKS.map(([to, label]) => <NavLink key={to} to={to}>{label}</NavLink>)}
        </nav>
        <span className="topbar-status muted small" aria-live="polite">
          <ApiStatus />
          {catchUp.running ? `Recuperando lo ocurrido mientras estaba cerrada (${catchUp.done}/${catchUp.total})…` : lastRefresh ? `Actualizado ${ago(lastRefresh)}` : "Conectando…"}
        </span>
      </header>
      <Ticker />
      <Toasts />
      <main className="container">
        <DataGuard />
        {storageError && !damaged && <p className="error" role="alert">{storageError}</p>}
        <Suspense fallback={<p className="muted">Cargando…</p>}>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/token/:mint" element={<TokenPage />} />
          <Route path="/practica" element={<Practice />} />
          <Route path="/diario" element={<Daily />} />
          <Route path="/biblioteca" element={<Library />} />
          <Route path="/wallets" element={<Wallets />} />
          <Route path="/multi" element={<Multi />} />
          <Route path="/comparar" element={<Compare />} />
          <Route path="/narrativas" element={<Narratives />} />
          <Route path="/repeticion" element={<Replay />} />
          <Route path="/repeticion/:mint" element={<Replay />} />
        </Routes>
        </Suspense>
        <p className="muted small footer">
          Datos de mercado: <a href="https://dexscreener.com" target="_blank" rel="noreferrer">DexScreener</a>. Velas históricas:{" "}
          <a href="https://www.geckoterminal.com" target="_blank" rel="noreferrer">GeckoTerminal</a>. Gráficos: <a href="https://www.tradingview.com/lightweight-charts/" target="_blank" rel="noreferrer">TradingView Lightweight Charts</a>. Todo se guarda solo en este navegador.
        </p>
      </main>
    </>
  );
}
