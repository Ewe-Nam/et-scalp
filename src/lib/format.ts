import type { ConnectionStatus, SizingMode, StrategyKind } from "./types";

export function money(value: number, currency = "USD", digits = 2): string {
  const sign = value < 0 ? "-" : "";
  const abs = Math.abs(value);
  return `${sign}${currency === "USD" ? "$" : ""}${abs.toLocaleString("en-US", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  })}${currency === "USD" ? "" : ` ${currency}`}`;
}

export function signedMoney(value: number, currency = "USD", digits = 2): string {
  const prefix = value > 0 ? "+" : "";
  return `${prefix}${money(value, currency, digits)}`;
}

export function pct(value: number, digits = 1): string {
  return `${value.toFixed(digits)}%`;
}

export function num(value: number, digits = 2): string {
  return value.toLocaleString("en-US", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

export function price(value: number, digits = 2): string {
  return value.toFixed(digits);
}

/** Masks all but the final 3 characters of a mock account identifier. */
export function maskAccountId(id: string): string {
  if (id.length <= 3) return "•".repeat(id.length);
  return `${"•".repeat(Math.max(4, id.length - 3))}${id.slice(-3)}`;
}

export function timeAgo(iso: string, now = Date.now()): string {
  const diff = Math.max(0, now - new Date(iso).getTime());
  const s = Math.floor(diff / 1000);
  if (s < 60) return `${s}s ago`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ${m % 60}m ago`;
  const d = Math.floor(h / 24);
  return `${d}d ago`;
}

export function duration(fromIso: string, now = Date.now()): string {
  const diff = Math.max(0, now - new Date(fromIso).getTime());
  const m = Math.floor(diff / 60000);
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ${m % 60}m`;
  return `${Math.floor(h / 24)}d ${h % 24}h`;
}

export function clockTime(iso: string): string {
  return new Date(iso).toLocaleTimeString("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

export function dateTime(iso: string): string {
  const d = new Date(iso);
  return `${d.toLocaleDateString("en-CA")} ${d.toLocaleTimeString("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  })}`;
}

export function dateOnly(iso: string): string {
  return new Date(iso).toLocaleDateString("en-CA");
}

export const STATUS_TONE: Record<ConnectionStatus, "long" | "warn" | "short"> = {
  Connected: "long",
  Delayed: "warn",
  Disconnected: "short",
};

export const SIZING_LABEL: Record<SizingMode, string> = {
  "fixed-lot": "Fixed lot",
  "fixed-cash": "Fixed cash risk",
  "percent-risk": "Percentage risk",
};

export const STRATEGY_LABEL: Record<StrategyKind, string> = {
  "momentum-pullback": "Momentum Pullback",
  "mean-reversion": "Mean Reversion",
  breakout: "Breakout",
};

export function titleCase(value: string): string {
  return value.replace(/(^|[\s-])\w/g, (c) => c.toUpperCase()).replace(/-/g, " ");
}
