"use client";

import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";
import type {
  BotState,
  BrokerAccount,
  ComplianceProfile,
  ComplianceRule,
  ComplianceStatus,
  RuleKey,
  ClosedTrade,
  DeskAlert,
  JournalEvent,
  JournalEventType,
  RiskOverrideMap,
  RiskRuleSet,
  PlatformAutomation,
  Platform,
  ProviderPolicy,
  RiskScopeKind,
  Severity,
  SimulatedPosition,
  StrategyProfile,
  Timeframe,
} from "../types";
import {
  DEFAULT_RULES,
  SEED_ACCOUNTS,
  SEED_NOW_MS,
  SEED_OVERRIDES,
  SEED_STRATEGIES,
} from "../mock/seed";
import { SYMBOLS } from "../mock/symbols";
import { runEngine, type PriceMap, type SimEvent } from "../sim/engine";
import { generateSignals } from "../sim/signals";
import { resolveRules } from "../risk/resolve";
import { SEED_PROVIDERS } from "../compliance/providers";
import { SEED_RULES } from "../compliance/rules";
import { scopeKey } from "../risk/resolve";
import type { FeedStatus, Quote, QuoteFailureKind, QuoteSnapshot } from "../quotes/types";

export type Theme = "light" | "dark";
export type WorkspaceTab = "strategy" | "position-control" | "live";

/**
 * The desk's view of its price feed.
 *
 * This is first-class state because every currency figure on screen - open
 * P&L, equity, whether a stop was hit - is computed from the prices it
 * describes. If the desk cannot say where a price came from and how old it is,
 * it cannot honestly show any of them.
 */
export interface FeedState {
  status: FeedStatus;
  /** Name of the feed in use, e.g. "OANDA practice". Null while simulated. */
  source: string | null;
  /** When the desk last successfully read the feed, in epoch milliseconds. */
  fetchedAt: number | null;
  /** Canonical symbols the configured feed cannot price. */
  unsupported: string[];
  /** Last known quote per canonical symbol. */
  quotes: Record<string, Quote>;
  /** Why the feed is not live, when it is not. */
  failure: QuoteFailureKind | null;
}

const INITIAL_FEED: FeedState = {
  status: "simulated",
  source: null,
  fetchedAt: null,
  unsupported: [],
  quotes: {},
  failure: null,
};

/**
 * How long a successful read stays "live".
 *
 * Measured from when the desk last reached the feed, not from the timestamp on
 * the price. Those are different questions: over a weekend the newest real
 * price is two days old while the feed itself is perfectly healthy, and a desk
 * that confuses the two cries outage every Saturday. Whether a market is open
 * is carried separately, by each quote's own `tradeable` flag.
 */
export const FEED_STALE_MS = 30_000;

let idCounter = 0;
export const newId = (prefix: string): string => {
  idCounter += 1;
  return `${prefix}-${Date.now().toString(36)}-${idCounter}`;
};

export interface DeskState {
  hydrated: boolean;

  /* data */
  accounts: BrokerAccount[];
  strategies: StrategyProfile[];
  defaults: RiskRuleSet;
  overrides: RiskOverrideMap;
  positions: SimulatedPosition[];
  closedTrades: ClosedTrade[];
  journal: JournalEvent[];
  alerts: DeskAlert[];
  /** Data-driven compliance rules. Editable by the account owner. */
  rules: ComplianceRule[];
  /** Prop-firm provider registry, including per-platform automation policy. */
  providers: ProviderPolicy[];

  /* ui / session */
  theme: Theme;
  selectedAccountId: string;
  selectedSymbol: string;
  timeframe: Timeframe;
  activeStrategyId: string;
  workspaceTab: WorkspaceTab;
  scopeKind: RiskScopeKind;
  scopeTargetAccount: string;
  scopeTargetSymbol: string;
  scopeTargetStrategy: string;
  rightPanelOpen: boolean;
  botState: BotState;
  /**
   * Modelled price per symbol, used only while no feed is configured.
   *
   * Per symbol rather than per position: the drift used to be computed inside
   * each position, so two positions on the same instrument wandered away from
   * each other and from the chart. One price per symbol is the only
   * arrangement that can be called a market at all.
   */
  simPrices: Record<string, number>;
  lastHeartbeat: number;
  /** What the desk is currently marking its simulated positions against. */
  feed: FeedState;
  /** Wall-clock anchor the seeded timestamps are currently expressed against. */
  dataEpoch: number;

  /* actions */
  setTheme: (t: Theme) => void;
  selectAccount: (id: string) => void;
  selectSymbol: (s: string) => void;
  setTimeframe: (t: Timeframe) => void;
  setWorkspaceTab: (t: WorkspaceTab) => void;
  setActiveStrategy: (id: string) => void;
  setScope: (patch: Partial<Pick<DeskState, "scopeKind" | "scopeTargetAccount" | "scopeTargetSymbol" | "scopeTargetStrategy">>) => void;
  toggleRightPanel: () => void;

  upsertAccount: (account: BrokerAccount) => void;
  removeAccount: (id: string) => void;
  toggleAccount: (id: string, enabled: boolean) => void;
  /** Writes the operator-maintained compliance profile for a prop-firm account. */
  setAccountCompliance: (id: string, profile: ComplianceProfile | undefined) => void;
  /** Operator opt-in to the simulated bot controls for one account. */
  setAutomationEnabled: (id: string, enabled: boolean) => void;

  upsertRule: (rule: ComplianceRule) => void;
  toggleRule: (id: string, enabled: boolean) => void;
  setRuleValue: (id: string, patch: Partial<ComplianceRule>) => void;
  removeRule: (id: string) => void;
  resetRules: () => void;
  /** Operator override of a provider's per-platform automation policy. */
  setPlatformPolicy: (providerId: string, platform: Platform, automation: PlatformAutomation) => void;

  upsertStrategy: (strategy: StrategyProfile) => void;
  duplicateStrategy: (id: string) => void;
  renameStrategy: (id: string, name: string) => void;
  removeStrategy: (id: string) => void;

  setDefaults: (patch: Partial<RiskRuleSet>) => void;
  setOverride: (kind: RiskScopeKind, key: string | undefined, patch: Partial<RiskRuleSet>) => void;
  clearOverrideField: (kind: RiskScopeKind, key: string | undefined, field: keyof RiskRuleSet) => void;
  clearScope: (kind: RiskScopeKind, key?: string) => void;

  closePosition: (id: string) => void;
  closeAllPositions: (accountId?: string) => void;
  modifyPosition: (id: string, patch: Partial<Pick<SimulatedPosition, "stopLoss" | "lots">>) => void;
  advanceSimulation: (now: number) => void;
  applyQuotes: (snapshot: QuoteSnapshot, now: number) => void;
  markFeedFailure: (kind: QuoteFailureKind, now: number) => void;

  setBotState: (state: BotState, note?: string) => void;
  logEvent: (
    type: JournalEventType,
    severity: Severity,
    message: string,
    details?: JournalEvent["details"],
    accountId?: string | null,
    symbol?: string | null,
    compliance?: JournalEvent["compliance"],
  ) => void;
  acknowledgeAlert: (id: string) => void;
  /**
   * Keys (`accountId:ruleKey`) of behaviour breaches already written to the
   * journal, so a re-render or a reload never writes the same breach twice.
   * A key drops out when its breach clears, so a recurrence is logged again.
   */
  loggedBreaches: string[];
  /**
   * Reconciles the journal with the behaviour breaches currently observed on
   * one account. Writes one event per newly appearing breach and nothing at all
   * when the set is unchanged.
   */
  syncComplianceBreaches: (
    accountId: string,
    active: Array<{
      ruleKey: RuleKey;
      name: string;
      detail: string;
      evidence?: string;
      blocking: boolean;
    }>,
    context: {
      accountLabel: string;
      status: ComplianceStatus;
      providerId: string | null;
      phase: string | null;
    },
  ) => void;
  resetDesk: () => void;
  /** Moves the desk's clock anchor and heartbeat to the given time. */
  rebaseTimestamps: (target: number) => void;
}

const seedState = () => ({
  accounts: SEED_ACCOUNTS,
  strategies: SEED_STRATEGIES,
  defaults: DEFAULT_RULES,
  overrides: SEED_OVERRIDES,
  // No seeded trades. The desk used to open with four positions and a day of
  // closed history written against static base prices, which meant every
  // figure on screen was a fixture rather than a result, and the first real
  // feed had to slide them onto current levels to stop them looking absurd.
  // The bot fills these now.
  positions: [] as SimulatedPosition[],
  closedTrades: [] as ClosedTrade[],
  journal: [] as JournalEvent[],
  alerts: [] as DeskAlert[],
  simPrices: Object.fromEntries(SYMBOLS.map((s) => [s.canonical, s.basePrice])),
  rules: SEED_RULES,
  providers: SEED_PROVIDERS,
  loggedBreaches: [] as string[],
  botState: "Paused" as BotState,
  lastHeartbeat: SEED_NOW_MS,
  dataEpoch: SEED_NOW_MS,
  feed: INITIAL_FEED,
});

export const useDesk = create<DeskState>()(
  persist(
    (set, get) => ({
      hydrated: false,
      ...seedState(),

      theme: "dark",
      // Empty string is this store's "nothing selected", the same value
      // removeAccount falls back to when the last account goes. The desk ships
      // with no accounts and no strategies, so that is where it starts;
      // useSelectedAccount already returns undefined and every screen reads it
      // as such.
      selectedAccountId: SEED_ACCOUNTS[0]?.id ?? "",
      selectedSymbol: "XAUUSD",
      timeframe: "5m",
      activeStrategyId: SEED_STRATEGIES[0]?.id ?? "",
      workspaceTab: "live",
      scopeKind: "global",
      scopeTargetAccount: SEED_ACCOUNTS[0]?.id ?? "",
      scopeTargetSymbol: "XAUUSD",
      scopeTargetStrategy: SEED_STRATEGIES[0]?.id ?? "",
      rightPanelOpen: true,

      setTheme: (theme) => set({ theme }),
      selectAccount: (selectedAccountId) => set({ selectedAccountId, scopeTargetAccount: selectedAccountId }),
      selectSymbol: (selectedSymbol) => set({ selectedSymbol }),
      setTimeframe: (timeframe) => set({ timeframe }),
      setWorkspaceTab: (workspaceTab) => set({ workspaceTab }),
      setActiveStrategy: (activeStrategyId) => set({ activeStrategyId, scopeTargetStrategy: activeStrategyId }),
      setScope: (patch) => set(patch),
      toggleRightPanel: () => set((s) => ({ rightPanelOpen: !s.rightPanelOpen })),

      upsertAccount: (account) =>
        set((s) => {
          const exists = s.accounts.some((a) => a.id === account.id);
          return {
            accounts: exists
              ? s.accounts.map((a) => (a.id === account.id ? account : a))
              : [...s.accounts, account],
          };
        }),

      removeAccount: (id) =>
        set((s) => {
          const next = s.accounts.filter((a) => a.id !== id);
          const overrides = { ...s.overrides };
          delete overrides[scopeKey("account", id)];
          return {
            accounts: next,
            overrides,
            positions: s.positions.filter((p) => p.accountId !== id),
            alerts: s.alerts.filter((a) => a.accountId !== id),
            selectedAccountId:
              s.selectedAccountId === id ? (next[0]?.id ?? "") : s.selectedAccountId,
            scopeTargetAccount:
              s.scopeTargetAccount === id ? (next[0]?.id ?? "") : s.scopeTargetAccount,
          };
        }),

      toggleAccount: (id, enabled) =>
        set((s) => ({
          accounts: s.accounts.map((a) => (a.id === id ? { ...a, enabled } : a)),
        })),

      setAccountCompliance: (id, compliance) =>
        set((s) => ({
          accounts: s.accounts.map((a) => (a.id === id ? { ...a, compliance } : a)),
        })),

      setAutomationEnabled: (id, automationEnabled) =>
        set((s) => ({
          accounts: s.accounts.map((a) => (a.id === id ? { ...a, automationEnabled } : a)),
        })),

      upsertRule: (rule) =>
        set((s) => {
          const exists = s.rules.some((r) => r.id === rule.id);
          return {
            rules: exists ? s.rules.map((r) => (r.id === rule.id ? rule : r)) : [...s.rules, rule],
          };
        }),

      // Locked rules are safety properties of this build and are never toggled.
      toggleRule: (id, enabled) =>
        set((s) => ({
          rules: s.rules.map((r) => (r.id === id && !r.locked ? { ...r, enabled } : r)),
        })),

      setRuleValue: (id, patch) =>
        set((s) => ({
          rules: s.rules.map((r) => (r.id === id && !r.locked ? { ...r, ...patch } : r)),
        })),

      removeRule: (id) =>
        set((s) => ({ rules: s.rules.filter((r) => r.id !== id || r.locked) })),

      resetRules: () => set({ rules: SEED_RULES }),

      setPlatformPolicy: (providerId, platform, automation) =>
        set((s) => ({
          providers: s.providers.map((p) =>
            p.id === providerId
              ? {
                  ...p,
                  platforms: {
                    ...p.platforms,
                    [platform]: {
                      ...p.platforms[platform],
                      automation,
                      userOverridden: true,
                      updatedAt: new Date().toISOString(),
                    },
                  },
                }
              : p,
          ),
        })),

      upsertStrategy: (strategy) =>
        set((s) => {
          const exists = s.strategies.some((x) => x.id === strategy.id);
          return {
            strategies: exists
              ? s.strategies.map((x) => (x.id === strategy.id ? strategy : x))
              : [...s.strategies, strategy],
          };
        }),

      duplicateStrategy: (id) =>
        set((s) => {
          const source = s.strategies.find((x) => x.id === id);
          if (!source) return s;
          const copy: StrategyProfile = {
            ...source,
            id: newId("str"),
            name: `${source.name} (copy)`,
            preset: "Custom",
            updatedAt: new Date().toISOString(),
          };
          return { strategies: [...s.strategies, copy], activeStrategyId: copy.id };
        }),

      renameStrategy: (id, name) =>
        set((s) => ({
          strategies: s.strategies.map((x) =>
            x.id === id ? { ...x, name, updatedAt: new Date().toISOString() } : x,
          ),
        })),

      removeStrategy: (id) =>
        set((s) => {
          const next = s.strategies.filter((x) => x.id !== id);
          const overrides = { ...s.overrides };
          delete overrides[scopeKey("strategy", id)];
          return {
            strategies: next,
            overrides,
            activeStrategyId: s.activeStrategyId === id ? (next[0]?.id ?? "") : s.activeStrategyId,
            scopeTargetStrategy:
              s.scopeTargetStrategy === id ? (next[0]?.id ?? "") : s.scopeTargetStrategy,
          };
        }),

      setDefaults: (patch) => set((s) => ({ defaults: { ...s.defaults, ...patch } })),

      setOverride: (kind, key, patch) =>
        set((s) => {
          const k = scopeKey(kind, key);
          if (kind === "global") return { defaults: { ...s.defaults, ...patch } };
          return { overrides: { ...s.overrides, [k]: { ...(s.overrides[k] ?? {}), ...patch } } };
        }),

      clearOverrideField: (kind, key, field) =>
        set((s) => {
          if (kind === "global") return s;
          const k = scopeKey(kind, key);
          const current = { ...(s.overrides[k] ?? {}) };
          delete current[field];
          const overrides = { ...s.overrides };
          if (Object.keys(current).length === 0) delete overrides[k];
          else overrides[k] = current;
          return { overrides };
        }),

      clearScope: (kind, key) =>
        set((s) => {
          if (kind === "global") return s;
          const overrides = { ...s.overrides };
          delete overrides[scopeKey(kind, key)];
          return { overrides };
        }),

      closePosition: (id) =>
        set((s) => {
          const p = s.positions.find((x) => x.id === id);
          if (!p) return s;
          const dir = p.direction === "long" ? 1 : -1;
          const pips = ((p.currentPrice - p.entryPrice) / p.pipSize) * dir;
          const pnl = Number((pips * p.pipValue * p.lots).toFixed(2));
          const closed: ClosedTrade = {
            id: newId("ct"),
            ticket: p.ticket,
            accountId: p.accountId,
            symbol: p.symbol,
            direction: p.direction,
            lots: p.lots,
            entryPrice: p.entryPrice,
            exitPrice: p.currentPrice,
            openedAt: p.openedAt,
            closedAt: new Date().toISOString(),
            pnl,
            rMultiple: Number((pips / 35).toFixed(2)),
            strategyId: p.strategyId,
            exitReason: "Manual close",
          };
          return {
            positions: s.positions.filter((x) => x.id !== id),
            closedTrades: [closed, ...s.closedTrades],
            journal: [
              makeEvent(
                "order.filled",
                pnl >= 0 ? "success" : "warning",
                `Simulated position ${p.ticket} on ${p.symbol} closed manually for ${pnl >= 0 ? "a gain" : "a loss"}.`,
                { ticket: p.ticket, exit: p.currentPrice, pnl, simulated: true },
                p.accountId,
                p.symbol,
              ),
              ...s.journal,
            ],
          };
        }),

      closeAllPositions: (accountId) =>
        set((s) => {
          const target = s.positions.filter((p) => !accountId || p.accountId === accountId);
          if (target.length === 0) return s;
          const now = new Date().toISOString();
          const closed: ClosedTrade[] = target
            .filter((p) => p.status !== "Pending")
            .map((p) => {
              const dir = p.direction === "long" ? 1 : -1;
              const pips = ((p.currentPrice - p.entryPrice) / p.pipSize) * dir;
              return {
                id: newId("ct"),
                ticket: p.ticket,
                accountId: p.accountId,
                symbol: p.symbol,
                direction: p.direction,
                lots: p.lots,
                entryPrice: p.entryPrice,
                exitPrice: p.currentPrice,
                openedAt: p.openedAt,
                closedAt: now,
                pnl: Number((pips * p.pipValue * p.lots).toFixed(2)),
                rMultiple: Number((pips / 35).toFixed(2)),
                strategyId: p.strategyId,
                exitReason: "Manual close" as const,
              };
            });
          const ids = new Set(target.map((p) => p.id));
          return {
            positions: s.positions.filter((p) => !ids.has(p.id)),
            closedTrades: [...closed, ...s.closedTrades],
            journal: [
              makeEvent(
                "bot.emergency-stop",
                "warning",
                `All simulated positions closed${accountId ? " for the selected account" : ""} (${target.length} ticket(s)).`,
                { tickets: target.length, simulated: true },
                accountId ?? null,
                null,
              ),
              ...s.journal,
            ],
          };
        }),

      modifyPosition: (id, patch) =>
        set((s) => ({
          positions: s.positions.map((p) => (p.id === id ? { ...p, ...patch } : p)),
          journal: [
            makeEvent(
              "stop.moved",
              "info",
              `Simulated ticket ${s.positions.find((p) => p.id === id)?.ticket ?? id} was modified by the operator.`,
              { ...patch, simulated: true },
              s.positions.find((p) => p.id === id)?.accountId ?? null,
              s.positions.find((p) => p.id === id)?.symbol ?? null,
            ),
            ...s.journal,
          ],
        })),

      /**
       * One step of the desk: prices, then the order lifecycle, then entries.
       *
       * This replaced tickPrices, which only nudged a number on each position.
       * Stops, targets, trailing, holding limits and every entry cap were
       * configured, validated and displayed, and nothing ever compared them to
       * a price - so a position opened once stayed open forever, and a daily
       * loss limit could not bind on a desk that never traded.
       *
       * Where the prices come from decides what may happen:
       *
       *   live      - the feed own quotes, for the symbols it prices. A symbol
       *               it cannot price is not advanced at all.
       *   simulated - a modelled walk, one price per symbol.
       *   stale     - nothing. No prices means no fills, no stops and no
       *               entries, which is the only honest answer when the desk
       *               cannot see the market.
       */
      advanceSimulation: (now) =>
        set((s) => {
          /* --- 1. prices ------------------------------------------- */
          let simPrices = s.simPrices;
          let prices: PriceMap = {};
          const spreads: Record<string, number> = {};

          if (s.feed.status === "live") {
            const live: Record<string, number> = {};
            for (const [symbol, q] of Object.entries(s.feed.quotes)) {
              live[symbol] = q.mid;
              if (q.spread !== null) {
                const meta = SYMBOLS.find((m) => m.canonical === symbol);
                if (meta) spreads[symbol] = Math.round(q.spread / (meta.pipSize / 10));
              }
            }
            prices = live;
          } else if (s.feed.status === "simulated") {
            const walked: Record<string, number> = {};
            for (const meta of SYMBOLS) {
              const base = simPrices[meta.canonical] ?? meta.basePrice;
              const drift = (Math.random() - 0.5) * meta.pipSize * 2.4;
              walked[meta.canonical] = Number((base + drift).toFixed(6));
              spreads[meta.canonical] = meta.typicalSpreadPoints;
            }
            simPrices = walked;
            prices = walked;
          }

          /* --- 2. the order lifecycle ------------------------------ */
          const rulesFor = (p: SimulatedPosition) =>
            resolveRules(s.defaults, s.overrides, {
              accountId: p.accountId,
              symbol: p.symbol,
              strategyId: p.strategyId,
              accounts: s.accounts,
              strategies: s.strategies,
            }).rules;

          const result = runEngine({ positions: s.positions, prices, rulesFor, now });
          let positions = result.positions;
          const closed = result.closed;
          const events: SimEvent[] = [...result.events];
          let botState = s.botState;

          /* --- 3. entries ------------------------------------------ */
          if (botState === "Running") {
            const signal = generateSignals({
              accounts: s.accounts,
              strategies: s.strategies,
              positions,
              closedTrades: [...closed, ...s.closedTrades],
              defaults: s.defaults,
              overrides: s.overrides,
              prices,
              spreads,
              activeStrategyId: s.activeStrategyId,
              selectedAccountId: s.selectedAccountId,
              now,
            });

            if (signal.halt) {
              // A day-stopping limit pauses the bot outright rather than
              // silently declining each entry. An operator who configured a
              // loss limit should see it act, not infer it from a quiet desk.
              botState = "Paused";
              events.push({
                type: "risk.circuit-breaker",
                severity: "warning",
                message: signal.halt.message,
                details: { reason: signal.halt.reason, simulated: true, realExecution: false },
                accountId: signal.halt.accountId,
                symbol: null,
              });
            } else if (signal.opened.length > 0) {
              positions = [...signal.opened, ...positions];
              events.push(...signal.events);
            }
          }

          if (!result.changed && events.length === 0 && botState === s.botState) {
            return { lastHeartbeat: now, simPrices };
          }

          /* --- 4. balances and equity ------------------------------ */
          const accounts = s.accounts.map((a) => {
            if (a.status === "Disconnected" || !a.enabled) return a;
            const realized = closed
              .filter((t) => t.accountId === a.id)
              .reduce((sum, t) => sum + t.pnl, 0);
            const balance = Number((a.balance + realized).toFixed(2));
            const openPnl = positions
              .filter((p) => p.accountId === a.id && p.status !== "Pending")
              .reduce((sum, p) => {
                const dir = p.direction === "long" ? 1 : -1;
                return sum + ((p.currentPrice - p.entryPrice) / p.pipSize) * dir * p.pipValue * p.lots;
              }, 0);
            return {
              ...a,
              balance,
              equity: Number((balance + openPnl).toFixed(2)),
              lastUpdate: a.status === "Connected" ? new Date(now).toISOString() : a.lastUpdate,
            };
          });

          const journal = events.length
            ? [
                ...events.map((e) =>
                  makeEvent(e.type, e.severity, e.message, e.details, e.accountId, e.symbol),
                ),
                ...s.journal,
              ].slice(0, 400)
            : s.journal;

          return {
            positions,
            closedTrades: closed.length ? [...closed, ...s.closedTrades] : s.closedTrades,
            accounts,
            botState,
            journal,
            simPrices,
            lastHeartbeat: now,
          };
        }),

      /**
       * Marks every open position against the feed's current prices.
       *
       * Positions are marked at the mid rather than at the side they would
       * close on. That is the conservative choice for a desk that is not
       * executing: it keeps an untouched position from showing a loss the
       * instant it opens, purely because of the spread. The spread is kept on
       * the quote, so a later build that simulates fills has it to hand.
       *
       * A symbol the feed cannot price is left exactly as it was rather than
       * nudged, so an unpriced position visibly stops moving instead of
       * blending in with the priced ones.
       */
      applyQuotes: (snapshot, now) =>
        set((s) => {
          const positions = s.positions.map((p) => {
            const quote = snapshot.quotes[p.symbol];
            if (!quote) return p;
            const mid = Number(quote.mid.toFixed(6));

            // Already marked once: just move the current price.
            if (p.markedToMarket) return { ...p, currentPrice: mid };

            // First real price for this symbol. Slide the whole position onto
            // current levels by one offset, so entry, stop and targets keep
            // the exact distances the simulation gave them.
            const shift = mid - p.currentPrice;
            const move = (v: number) => Number((v + shift).toFixed(6));
            return {
              ...p,
              entryPrice: move(p.entryPrice),
              stopLoss: p.stopLoss === null ? null : move(p.stopLoss),
              takeProfits: p.takeProfits.map((t) => ({ ...t, price: move(t.price) })),
              currentPrice: mid,
              markedToMarket: true,
            };
          });

          const accounts = s.accounts.map((a) => {
            if (a.status === "Disconnected" || !a.enabled) return a;
            const openPnl = positions
              .filter((p) => p.accountId === a.id && p.status !== "Pending")
              .reduce((sum, p) => {
                const dir = p.direction === "long" ? 1 : -1;
                return sum + ((p.currentPrice - p.entryPrice) / p.pipSize) * dir * p.pipValue * p.lots;
              }, 0);
            return {
              ...a,
              equity: Number((a.balance + openPnl).toFixed(2)),
              lastUpdate: new Date(now).toISOString(),
            };
          });

          return {
            positions,
            accounts,
            lastHeartbeat: now,
            feed: {
              status: "live" as FeedStatus,
              source: snapshot.source,
              fetchedAt: snapshot.fetchedAt,
              unsupported: snapshot.unsupported,
              quotes: snapshot.quotes,
              failure: null,
            },
          };
        }),

      /**
       * Records that the feed could not be read.
       *
       * A feed that was never configured is a different thing from one that
       * broke: the first is simulated and may drift, the second is stale and
       * must freeze. Collapsing them would let a desk with expired credentials
       * carry on showing lively, meaningless numbers.
       */
      markFeedFailure: (kind, now) =>
        set((s) => ({
          lastHeartbeat: now,
          feed: {
            ...s.feed,
            status:
              kind === "not-configured" ? ("simulated" as FeedStatus) : ("stale" as FeedStatus),
            source: kind === "not-configured" ? null : s.feed.source,
            failure: kind,
          },
        })),

      setBotState: (state, note) =>
        set((s) => {
          const typeMap: Record<BotState, JournalEventType> = {
            Running: "bot.start",
            Paused: "bot.pause",
            Stopped: "bot.stop",
            Error: "connection.error",
          };
          return {
            botState: state,
            journal: [
              makeEvent(
                typeMap[state],
                state === "Running" ? "success" : state === "Error" ? "error" : "warning",
                note ?? `Bot state changed to ${state} (paper trading).`,
                { state, realExecution: false },
                s.selectedAccountId,
                null,
              ),
              ...s.journal,
            ],
          };
        }),

      logEvent: (type, severity, message, details = {}, accountId = null, symbol = null, compliance) =>
        set((s) => ({
          journal: [
            makeEvent(type, severity, message, details, accountId, symbol, compliance),
            ...s.journal,
          ],
        })),

      acknowledgeAlert: (id) =>
        set((s) => ({
          alerts: s.alerts.map((a) => (a.id === id ? { ...a, acknowledged: true } : a)),
        })),

      syncComplianceBreaches: (accountId, active, context) =>
        set((s) => {
          const prefix = `${accountId}:`;
          const activeKeys = active.map((b) => `${prefix}${b.ruleKey}`);
          const previous = s.loggedBreaches.filter((k) => k.startsWith(prefix));

          // Nothing appeared and nothing cleared — leave the store untouched so
          // this never causes a render.
          const unchanged =
            previous.length === activeKeys.length &&
            [...previous].sort().join("|") === [...activeKeys].sort().join("|");
          if (unchanged) return s;

          const fresh = active.filter((b) => !s.loggedBreaches.includes(`${prefix}${b.ruleKey}`));
          const events = fresh.map((b) =>
            makeEvent(
              "compliance.rule-breach",
              b.blocking ? "error" : "warning",
              `Simulated activity on ${context.accountLabel} breached "${b.name}" — ${b.detail}`,
              {
                rule: b.name,
                ruleKey: b.ruleKey,
                observed: b.evidence ?? "",
                blocking: b.blocking,
                simulated: true,
              },
              accountId,
              null,
              {
                providerId: context.providerId,
                phase: context.phase,
                status: context.status,
                ruleKey: b.ruleKey,
              },
            ),
          );

          return {
            loggedBreaches: [
              ...s.loggedBreaches.filter((k) => !k.startsWith(prefix)),
              ...activeKeys,
            ],
            journal: events.length ? [...events, ...s.journal] : s.journal,
          };
        }),

      /**
       * Back to an empty desk: accounts, strategies and rules as shipped, and
       * no trades at all. It no longer restores a day of invented history,
       * because there is none to restore - the bot produces whatever is here.
       */
      resetDesk: () => {
        set({ ...seedState() });
        get().rebaseTimestamps(Date.now());
      },

      /**
       * Moves the desk's clock anchor to the current time.
       *
       * It used to drag the shipped accounts and strategies forward with it,
       * so a demo desk never looked abandoned after a few days on the shelf.
       * Nothing is shipped any more, so every account and strategy it would
       * touch is one the operator made - and rewriting those dates is the
       * same fault this function already refuses to commit against trading
       * records: a strategy last edited on Tuesday would read as edited today,
       * and "when did I last change this" is a question the operator needs a
       * true answer to. Only the anchor and the heartbeat move now.
       */
      rebaseTimestamps: (target) =>
        set((s) => {
          const delta = target - s.dataEpoch;
          if (Math.abs(delta) < 60_000) return s;
          return { dataEpoch: target, lastHeartbeat: target };
        }),
    }),
    {
      name: "et-scalp",
      // Bump when the seeded data model changes so stale local state is
      // dropped. With no `migrate` function, zustand discards a store whose
      // version does not match and falls back to the defaults - which is the
      // whole point here, not an oversight.
      //
      // 7: seeded positions and closed trades removed, and the order engine
      // added. A store persisted under 6 holds fixtures with no `initialLots`
      // and no engine behind them.
      // 8: the seeded accounts and strategies removed. Taking them out of this
      // file alone would not have taken them off anyone's desk - a browser
      // that had already loaded the app held its own copy of all five
      // accounts in localStorage and would have gone on showing them. The
      // bump is what actually clears them.
      version: 8,
      storage: createJSONStorage(() => localStorage),
      // The server render and the first client render both use the seed state.
      // Persisted settings are merged in after mount (see DeskProvider), which
      // keeps hydration deterministic.
      skipHydration: true,
      partialize: (s) => {
        // `feed` is deliberately not persisted. A quote restored from an
        // earlier session would come back wearing a "live" badge while being
        // hours old; the desk starts in simulated mode and earns its way back
        // to live by actually reaching the feed.
        const { hydrated: _hydrated, feed: _feed, ...rest } = s;
        void _hydrated;
        void _feed;
        return rest;
      },
    },
  ),
);

/** Called once on mount to merge locally persisted UI settings into the store. */
export async function hydrateDesk(): Promise<void> {
  await useDesk.persist.rehydrate();
  useDesk.getState().rebaseTimestamps(Date.now());
  useDesk.setState({ hydrated: true });
}

function makeEvent(
  type: JournalEventType,
  severity: Severity,
  message: string,
  details: JournalEvent["details"],
  accountId: string | null,
  symbol: string | null,
  compliance?: JournalEvent["compliance"],
): JournalEvent {
  return {
    id: newId("jr"),
    timestamp: new Date().toISOString(),
    accountId,
    symbol,
    type,
    severity,
    message,
    details,
    compliance,
  };
}
