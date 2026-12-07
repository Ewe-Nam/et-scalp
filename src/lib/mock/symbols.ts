import type { SymbolMeta } from "../types";

export const SYMBOLS: SymbolMeta[] = [
  {
    canonical: "XAUUSD",
    contractSize: 100,
    display: "Gold / USD",
    pipSize: 0.1,
    digits: 2,
    // 44, measured against a live OANDA practice feed, where gold sits around
    // 40 points and reaches 46. It read 24 - a modelled figure from before
    // there was a feed to check it against - which made gold look like a
    // tighter instrument than it is everywhere this table is consulted: the
    // simulated spread when no feed is reachable, and the spread floor a
    // strategy preset is held to.
    typicalSpreadPoints: 44,
    basePrice: 2418.6,
    category: "Metals",
  },
  {
    canonical: "EURUSD",
    contractSize: 100000,
    display: "Euro / USD",
    pipSize: 0.0001,
    digits: 5,
    typicalSpreadPoints: 8,
    basePrice: 1.0872,
    category: "FX",
  },
  {
    canonical: "GBPUSD",
    contractSize: 100000,
    display: "Sterling / USD",
    pipSize: 0.0001,
    digits: 5,
    typicalSpreadPoints: 11,
    basePrice: 1.2714,
    category: "FX",
  },
  {
    canonical: "USDJPY",
    contractSize: 100000,
    display: "USD / Yen",
    pipSize: 0.01,
    digits: 3,
    typicalSpreadPoints: 9,
    basePrice: 156.42,
    category: "FX",
  },
  {
    canonical: "US30",
    contractSize: 1,
    display: "Wall Street 30",
    pipSize: 1,
    digits: 1,
    typicalSpreadPoints: 32,
    basePrice: 39421.5,
    category: "Indices",
  },
  {
    canonical: "NAS100",
    contractSize: 1,
    display: "US Tech 100",
    pipSize: 1,
    digits: 1,
    typicalSpreadPoints: 28,
    basePrice: 18234.8,
    category: "Indices",
  },
  {
    canonical: "USOIL",
    contractSize: 1000,
    display: "WTI Crude",
    pipSize: 0.01,
    digits: 2,
    typicalSpreadPoints: 18,
    basePrice: 78.44,
    category: "Energy",
  },
  {
    canonical: "BTCUSD",
    contractSize: 1,
    display: "Bitcoin / USD",
    pipSize: 1,
    digits: 1,
    typicalSpreadPoints: 1400,
    basePrice: 61240,
    category: "Crypto",
  },
];

export const SYMBOL_BY_NAME: Record<string, SymbolMeta> = Object.fromEntries(
  SYMBOLS.map((s) => [s.canonical, s]),
);

export function symbolMeta(canonical: string): SymbolMeta {
  return (
    SYMBOL_BY_NAME[canonical] ?? {
      canonical,
      display: canonical,
      pipSize: 0.0001,
      digits: 5,
      typicalSpreadPoints: 10,
      basePrice: 1,
      contractSize: 100000,
      category: "FX",
    }
  );
}
