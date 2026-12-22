import { symbolMeta } from "../mock/symbols";
import type { SessionName, StrategyProfile } from "../types";

/**
 * The sessions a new profile looks for entries in: Tokyo, London and New York.
 * Any one of them being open is enough. (Master 04G.3.)
 *
 * Used when a profile is created and nowhere else. A stored profile or
 * assignment always carries its own sessions, and an empty list there is the
 * operator's choice, not a gap to fill.
 */
export const DEFAULT_SESSIONS: readonly SessionName[] = ["Tokyo", "London", "New York"];

/**
 * The narrowest spread limit that still lets these symbols trade.
 *
 * The presets are written in FX-shaped numbers - 14 points, 28 points - which
 * is right for EURUSD and nonsense for gold, and the preset does not know
 * which the profile trades. Applied flatly to a gold profile, Balanced caps
 * the spread at 28 against a market quoting 40-46, so every signal is
 * generated and then thrown away. The operator sees a strategy that produces
 * nothing and no reason given.
 *
 * So a preset sets its own number or this floor, whichever is wider. The
 * margin over the typical spread leaves room for ordinary widening without
 * waving through a genuinely bad market. For FX the floor lands below the
 * preset and nothing changes; for gold and the indices it takes over.
 */
export function spreadFloorFor(symbols: string[]): number {
  const widest = symbols.reduce((w, s) => Math.max(w, symbolMeta(s).typicalSpreadPoints), 0);
  return Math.round(widest * 1.25);
}

/** What the editor starts a new profile from. */
export function blankProfile(id: string, accountId?: string): StrategyProfile {
  return {
    id,
    name: "New profile",
    preset: "Balanced",
    kind: "momentum-pullback",
    accountIds: accountId ? [accountId] : [],
    symbols: ["XAUUSD"],
    direction: "both",
    timeframe: "5m",
    sessions: [...DEFAULT_SESSIONS],
    customWindow: { enabled: false, start: "08:00", end: "17:00" },
    trendFilter: true,
    volatilityFilter: true,
    // Set from the symbol this profile ships trading, not from a flat number.
    // A new profile trades gold, and gold does not quote at the Balanced
    // preset's 28: it runs 40-46 on a live feed. Left at 28 the profile would
    // reject every entry it generated and read as a bot that never trades -
    // exactly how the seeded gold strategy behaved until its spread tier was
    // raised. A profile that cannot trade its own default symbol is not a
    // starting point.
    spreadLimitPoints: spreadFloorFor(["XAUUSD"]),
    cooldownSeconds: 240,
    newsBlackout: true,
    entrySensitivity: 5,
    updatedAt: new Date().toISOString(),
  };
}
