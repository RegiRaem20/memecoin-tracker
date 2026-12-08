import { useEffect, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { Link, Route, Routes } from "react-router-dom";
import { configured, supabase } from "./lib/supabase";
import Login from "./pages/Login";
import Home from "./pages/Home";
import TokenPage from "./pages/TokenPage";
import Practice from "./pages/Practice";

export default function App() {
  const [session, setSession] = useState<Session | null | undefined>(undefined);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, []);

  if (!configured) {
    return (
      <main className="container">
        <h1>Falta configurar la app</h1>
        <p>Añade VITE_SUPABASE_URL y VITE_SUPABASE_ANON_KEY en Vercel (ver docs/SETUP.md) y vuelve a desplegar.</p>
      </main>
    );
  }
  if (session === undefined) return <main className="container">Cargando…</main>;
  if (!session) return <Login />;

  return (
    <>
      <header className="topbar">
        <nav className="nav">
          <Link to="/" className="brand">Memecoin Tracker</Link>
          <Link to="/practica">Práctica</Link>
        </nav>
        <button className="link" onClick={() => supabase.auth.signOut()}>Salir</button>
      </header>
      <main className="container">
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/token/:mint" element={<TokenPage />} />
          <Route path="/practica" element={<Practice />} />
        </Routes>
      </main>
    </>
  );
}
