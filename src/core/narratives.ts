// Tracker de narrativas: agrupa tus monedas por narrativa (detectada por nombre o puesta por ti).
import type { MarketData } from "../../supabase/functions/_shared/types.ts";
import type { AppState, Token } from "./types";

export const NARRATIVES: { name: string; emoji: string; words: string[] }[] = [
  { name: "IA y agentes", emoji: "🤖", words: ["ai", "agent", "gpt", "bot", "neural", "llm", "robot", "agi", "claude", "grok", "openai", "virtual"] },
  { name: "Perros", emoji: "🐶", words: ["dog", "doge", "inu", "shib", "wif", "pup", "puppy", "bonk", "shiba", "corgi", "dawg"] },
  { name: "Gatos", emoji: "🐱", words: ["cat", "kitty", "meow", "popcat", "mew", "neko", "kitten"] },
  { name: "Ranas y Pepe", emoji: "🐸", words: ["pepe", "frog", "toad", "kek"] },
  { name: "Otros animales", emoji: "🐒", words: ["monkey", "ape", "penguin", "pengu", "hippo", "moo", "deng", "goat", "bear", "bull", "fish", "duck", "bird", "rat", "hamster", "capy"] },
  { name: "Política", emoji: "🏛", words: ["trump", "maga", "biden", "kamala", "president", "vote", "usa", "america", "melania", "barron"] },
  { name: "Celebridades", emoji: "⭐", words: ["elon", "musk", "kanye", "ye", "drake", "taylor", "mrbeast", "tate", "celeb"] },
  { name: "Anime y gaming", emoji: "🎮", words: ["anime", "waifu", "chan", "kun", "game", "gamer", "pixel", "pokemon", "goku"] },
  { name: "Memes de internet", emoji: "😂", words: ["meme", "chad", "wojak", "giga", "based", "npc", "sigma", "rizz", "skibidi", "brainrot", "fart", "lol"] },
  { name: "Cripto y Solana", emoji: "◎", words: ["solana", "pump", "btc", "bitcoin", "eth", "jup", "raydium", "crypto"] },
  { name: "Comida", emoji: "🍔", words: ["burger", "pizza", "food", "taco", "banana", "apple", "milk", "coffee", "cheese", "rice"] },
  { name: "Religión y cultos", emoji: "🛐", words: ["god", "jesus", "cult", "church", "pray", "bible", "angel", "devil", "satan"] },
  { name: "Ciencia y espacio", emoji: "🚀", words: ["moon", "mars", "space", "rocket", "alien", "nasa", "planet", "star", "science", "quantum"] },
];

const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

/** Narrativas detectadas por palabras en el nombre y el símbolo. */
export function detectNarratives(t: Pick<Token, "name" | "symbol">): string[] {
  const text = norm(`${t.name ?? ""} ${t.symbol ?? ""}`);
  const words = new Set(text.split(/[^a-z0-9]+/).filter(Boolean));
  const out: string[] = [];
  for (const n of NARRATIVES) {
    if (n.words.some((w) => (w.length <= 3 ? words.has(w) : text.includes(w)))) out.push(n.name);
  }
  return out;
}

export const narrativesOf = (s: AppState, mint: string): string[] =>
  s.narratives?.[mint] ?? (s.tokens[mint] ? detectNarratives(s.tokens[mint]) : []);

export const emojiOf = (name: string) => NARRATIVES.find((n) => n.name === name)?.emoji ?? "🏷";

export interface NarrativeStat {
  name: string; emoji: string; mints: string[];
  avgH24: number | null; avgH1: number | null; sinceAdded: number | null;
  mcTotal: number; best: { mint: string; h24: number } | null;
  dead: number; trades: number; pnlSol: number; wins: number;
}

export function narrativeStats(s: AppState, markets: Map<string, MarketData>, closed: { mint: string; pnlSol: number }[]): NarrativeStat[] {
  const map = new Map<string, NarrativeStat>();
  for (const mint of Object.keys(s.tokens)) {
    const list = narrativesOf(s, mint);
    for (const name of list.length ? list : ["Sin narrativa"]) {
      if (!map.has(name)) map.set(name, { name, emoji: emojiOf(name), mints: [], avgH24: null, avgH1: null, sinceAdded: null, mcTotal: 0, best: null, dead: 0, trades: 0, pnlSol: 0, wins: 0 });
      map.get(name)!.mints.push(mint);
    }
  }
  const avg = (xs: (number | null | undefined)[]) => { const v = xs.filter((x): x is number => x != null && Number.isFinite(x)); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };
  for (const st of map.values()) {
    const ms = st.mints.map((m) => markets.get(m));
    st.avgH24 = avg(ms.map((m) => m?.change?.h24));
    st.avgH1 = avg(ms.map((m) => m?.change?.h1));
    st.sinceAdded = avg(st.mints.map((m) => { const p = s.prints?.[m]?.mc, now = markets.get(m)?.marketCapUsd; return p && now ? ((now - p) / p) * 100 : null; }));
    st.mcTotal = ms.reduce((a, m) => a + (m?.marketCapUsd ?? 0), 0);
    for (const m of st.mints) { const h = markets.get(m)?.change?.h24; if (h != null && (!st.best || h > st.best.h24)) st.best = { mint: m, h24: h }; }
    st.dead = st.mints.filter((m) => s.graves?.[m]).length;
    const tr = closed.filter((t) => st.mints.includes(t.mint));
    st.trades = tr.length; st.pnlSol = tr.reduce((a, t) => a + t.pnlSol, 0); st.wins = tr.filter((t) => t.pnlSol > 0).length;
  }
  return [...map.values()].sort((a, b) => (b.avgH24 ?? -1e9) - (a.avgH24 ?? -1e9));
}
