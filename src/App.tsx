import { Link, Route, Routes } from "react-router-dom";
import { useApp } from "./core/AppContext";
import { ago } from "./lib/format";
import Home from "./pages/Home";
import Practice from "./pages/Practice";
import Daily from "./pages/Daily";
import Library from "./pages/Library";
import Ticker from "./ui/Ticker";
import TokenPage from "./pages/TokenPage";

export default function App() {
  const { lastRefresh, catchUp, storageError } = useApp();
  return (
    <>
      <header className="topbar">
        <nav className="nav">
          <Link to="/" className="brand">Memecoin Tracker</Link>
          <Link to="/practica">Práctica</Link>
          <Link to="/diario">Registro diario</Link>
          <Link to="/biblioteca">Biblioteca</Link>
        </nav>
        <span className="muted small">
          {catchUp.running ? `Recuperando lo ocurrido mientras estaba cerrada (${catchUp.done}/${catchUp.total})…` : lastRefresh ? `Actualizado ${ago(lastRefresh)}` : "Conectando…"}
        </span>
      </header>
      <Ticker />
      <main className="container">
        {storageError && <p className="error">{storageError}</p>}
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/token/:mint" element={<TokenPage />} />
          <Route path="/practica" element={<Practice />} />
          <Route path="/diario" element={<Daily />} />
          <Route path="/biblioteca" element={<Library />} />
        </Routes>
        <p className="muted small footer">
          Datos de mercado: <a href="https://dexscreener.com" target="_blank" rel="noreferrer">DexScreener</a>. Velas históricas:{" "}
          <a href="https://www.geckoterminal.com" target="_blank" rel="noreferrer">GeckoTerminal</a>. Gráficos: <a href="https://www.tradingview.com/lightweight-charts/" target="_blank" rel="noreferrer">TradingView Lightweight Charts</a>. Todo se guarda solo en este navegador.
        </p>
      </main>
    </>
  );
}
