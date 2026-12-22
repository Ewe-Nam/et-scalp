"use client";

import { create } from "zustand";
import {
  cloneConfig,
  configFromStrategy,
  type StrategyAssignmentConfig,
} from "@/lib/strategy/assignment";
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
import type { NewsPolicy } from "../news/calendar";
import type { DeskCommand, DeskData, DeskSnapshot, FeedState } from "../desk/types";
import { JOURNAL_LIMIT, applyCommand, newId, seedDeskData } from "../desk/reduce";

export type Theme = "light" | "dark";
export type WorkspaceTab = "strategy" | "position-control" | "live";

export type { FeedState };
// Re-exported from here because this is where callers have always reached for
// them, and the move to the server is not a reason to touch twenty files.
export { FEED_STALE_MS, newId } from "../desk/reduce";

/**
 * The desk, as a browser sees it.
 *
 * It used to be the desk itself: the trading loop ran on a `setInterval` in
 * this store, and `localStorage` was the only copy of the positions. That
 * meant the bot stopped when the tab closed, which is a limitation of the
 * design rather than a feature of it.
 *
 * Now the Durable Object owns everything that trades, and this is a view of
 * it. Two kinds of state live here and they behave differently:
 *
 *   - View state — theme, which symbol is charted, which tab is open, how
 *     wide the rail is. Belongs to this browser, differs between two of them,
 *     and is still persisted to `localStorage`.
 *   - Desk state — accounts, strategies, rules, positions, the bot. Mirrored
 *     from the server on every poll and never persisted here, because a stale
 *     copy of a position is worse than no copy at all.
 *
 * Every action that changes desk state does two things: applies the command
 * locally so the UI responds to the click immediately, and sends the same
 * command to the server. The snapshot that comes back is the authority. Both
 * sides run the same `applyCommand`, so there is one implementation of what a
 * button does, not two.
 */
export interface DeskState extends DeskSnapshot {
  /** True once the first server snapshot has landed. */
  hydrated: boolean;

  /* view state — this browser's, not the desk's */
  theme: Theme;
  selectedSymbol: string;
  timeframe: Timeframe;
  workspaceTab: WorkspaceTab;
  scopeKind: RiskScopeKind;
  scopeTargetAccount: string;
  scopeTargetSymbol: string;
  scopeTargetStrategy: string;
  rightPanelOpen: boolean;

  setTheme: (t: Theme) => void;
  selectAccount: (id: string) => void;
  selectSymbol: (s: string) => void;
  setTimeframe: (t: Timeframe) => void;
  setWorkspaceTab: (t: WorkspaceTab) => void;
  setActiveStrategy: (id: string) => void;
  setScope: (
    patch: Partial<
      Pick<
        DeskState,
        "scopeKind" | "scopeTargetAccount" | "scopeTargetSymbol" | "scopeTargetStrategy"
      >
    >,
  ) => void;
  toggleRightPanel: () => void;
  /**
   * Confirmations the operator has asked not to see again, by action key.
   *
   * View state, so it lives in this browser and never reaches the server or
   * another operator. Per action rather than one global switch: waving away
   * the pause confirmation should not also wave away the one in front of
   * closing every open ticket.
   */
  confirmSkips: Record<string, boolean>;
  setConfirmSkip: (key: string, skip: boolean) => void;
  restoreConfirms: () => void;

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
  /* strategy assignments (Master 04E, A3) */
  assignAccount: (strategyId: string, accountId: string) => void;
  unassignAccount: (assignmentId: string) => void;
  setAssignmentConfig: (assignmentId: string, patch: Partial<StrategyAssignmentConfig>) => void;
  setAssignmentEnabled: (assignmentId: string, enabled: boolean) => void;
  duplicateStrategy: (id: string) => void;
  renameStrategy: (id: string, name: string) => void;
  removeStrategy: (id: string) => void;

  setDefaults: (patch: Partial<RiskRuleSet>) => void;
  setNewsPolicy: (policy: Omit<NewsPolicy, "version">) => void;
  setOverride: (kind: RiskScopeKind, key: string | undefined, patch: Partial<RiskRuleSet>) => void;
  clearOverrideField: (kind: RiskScopeKind, key: string | undefined, field: keyof RiskRuleSet) => void;
  clearScope: (kind: RiskScopeKind, key?: string) => void;

  closePosition: (id: string) => void;
  closeAllPositions: (accountId?: string) => void;
  modifyPosition: (id: string, patch: Partial<Pick<SimulatedPosition, "stopLoss" | "lots">>) => void;

  setBotState: (state: BotState, note?: string) => void;
  /**
   * Bind this desk to the engine, or release it.
   *
   * Operator-only by construction: it goes out as a desk command over the
   * session-authenticated desk route, the same path as every other control on
   * this page. There is no agent-authenticated route that can produce it.
   */
  setEngineBinding: (bound: boolean) => void;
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
   * Reconciles the journal with the behaviour breaches currently observed on
   * one account. Writes one event per newly appearing breach and nothing at
   * all when the set is unchanged.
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
  /** Replaces the desk half of this store with a server snapshot. */
  applySnapshot: (snapshot: DeskSnapshot) => void;
}

/* ------------------------------------------------------------------ store */

const viewState = {
  theme: "dark" as Theme,
  selectedSymbol: "XAUUSD",
  timeframe: "5m" as Timeframe,
  workspaceTab: "live" as WorkspaceTab,
  scopeKind: "global" as RiskScopeKind,
  scopeTargetAccount: "",
  scopeTargetSymbol: "XAUUSD",
  scopeTargetStrategy: "",
  rightPanelOpen: true,
  confirmSkips: {} as Record<string, boolean>,
};

/** The desk fields of the store, as the reducers want them. */
function deskDataOf(s: DeskState): DeskData {
  return {
    accounts: s.accounts,
    strategies: s.strategies,
    defaults: s.defaults,
    overrides: s.overrides,
    positions: s.positions,
    closedTrades: s.closedTrades,
    alerts: s.alerts,
    rules: s.rules,
    providers: s.providers,
    botState: s.botState,
    activeStrategyId: s.activeStrategyId,
    selectedAccountId: s.selectedAccountId,
    simPrices: s.simPrices,
    lastHeartbeat: s.lastHeartbeat,
    feed: s.feed,
    dataEpoch: s.dataEpoch,
    loggedBreaches: s.loggedBreaches,
    // Needed by the optimistic replay so same-provider duplicate detection
    // sees the assignments that already exist, not an empty list.
    assignments: s.assignments,
    newsPolicy: s.newsPolicy,
    news: s.news,
  };
}

export const useDesk = create<DeskState>()(
  persist(
    (set, get) => {
      /**
       * Applies commands here and sends them on.
       *
       * The local apply is what makes a click feel like a click; the send is
       * what makes it true. If the send fails the next poll overwrites
       * whatever was applied optimistically, which is the right way round —
       * the server is the desk.
       */
      const dispatch = (...commands: DeskCommand[]) => {
        // A command that changes nothing is not sent. The compliance logger
        // re-runs on every poll and re-asserts the same set of breaches each
        // time; without this, a desk sitting still would POST every 2.5
        // seconds forever. `applyCommand` hands back the state it was given
        // when it decides there is nothing to do, so the check is a reference
        // comparison rather than a deep one.
        const effective: DeskCommand[] = [];

        set((s) => {
          let data = deskDataOf(s);
          const events: JournalEvent[] = [];
          for (const command of commands) {
            // No operator. The browser cannot establish who is signed in
            // in a way the desk should trust, so the optimistic replay runs
            // unattributed: it previews ordinary commands and declines to
            // preview an evidence write, which only the server can attribute.
            // The snapshot that comes back carries the stamped record.
            const result = applyCommand(data, command, {
              operatorId: null,
              now: Date.now(),
            });
            if (result.data !== data || result.events.length > 0) effective.push(command);
            data = result.data;
            events.push(...result.events);
          }
          return {
            ...data,
            journal: events.length
              ? [...events, ...s.journal].slice(0, JOURNAL_LIMIT)
              : s.journal,
          };
        });

        if (effective.length > 0) void send(effective);
      };

      return {
        hydrated: false,
        ...seedDeskData(),
        journal: [] as JournalEvent[],
        ...viewState,

        /* --- view state ------------------------------------------- */
        setTheme: (theme) => set({ theme }),
        selectSymbol: (selectedSymbol) => set({ selectedSymbol }),
        setTimeframe: (timeframe) => set({ timeframe }),
        setWorkspaceTab: (workspaceTab) => set({ workspaceTab }),
        setScope: (patch) => set(patch),
        toggleRightPanel: () => set((s) => ({ rightPanelOpen: !s.rightPanelOpen })),
        setConfirmSkip: (key, skip) =>
          set((s) => ({ confirmSkips: { ...s.confirmSkips, [key]: skip } })),
        restoreConfirms: () => set({ confirmSkips: {} }),

        // Which account and strategy are on screen is also what the bot
        // trades — the live panel has always implied as much — so these two
        // are desk commands rather than view state. The scope target follows
        // locally, because that one really is just a form.
        selectAccount: (id) => {
          set({ scopeTargetAccount: id });
          dispatch({ type: "selectAccount", id });
        },
        setActiveStrategy: (id) => {
          set({ scopeTargetStrategy: id });
          dispatch({ type: "setActiveStrategy", id });
        },

        /* --- accounts --------------------------------------------- */
        upsertAccount: (account) => dispatch({ type: "upsertAccount", account }),
        removeAccount: (id) => {
          const next = get().accounts.filter((a) => a.id !== id);
          if (get().scopeTargetAccount === id) set({ scopeTargetAccount: next[0]?.id ?? "" });
          dispatch({ type: "removeAccount", id });
        },
        toggleAccount: (id, enabled) => dispatch({ type: "toggleAccount", id, enabled }),
        setAccountCompliance: (id, compliance) =>
          dispatch({ type: "setAccountCompliance", id, compliance }),
        setAutomationEnabled: (id, enabled) =>
          dispatch({ type: "setAutomationEnabled", id, enabled }),

        /* --- compliance rules ------------------------------------- */
        upsertRule: (rule) => dispatch({ type: "upsertRule", rule }),
        toggleRule: (id, enabled) => dispatch({ type: "toggleRule", id, enabled }),
        setRuleValue: (id, patch) => dispatch({ type: "setRuleValue", id, patch }),
        removeRule: (id) => dispatch({ type: "removeRule", id }),
        resetRules: () => dispatch({ type: "resetRules" }),
        setPlatformPolicy: (providerId, platform, automation) =>
          dispatch({ type: "setPlatformPolicy", providerId, platform, automation }),

        /* --- strategies ------------------------------------------- */
        upsertStrategy: (strategy) => dispatch({ type: "upsertStrategy", strategy }),
        // The copy is built here rather than on the server so the new id is
        // known immediately and can be selected without waiting for a round
        // trip to tell us what it was called.
        duplicateStrategy: (id) => {
          const source = get().strategies.find((x) => x.id === id);
          if (!source) return;
          const copy: StrategyProfile = {
            ...source,
            id: newId("str"),
            name: `${source.name} (copy)`,
            preset: "Custom",
            updatedAt: new Date().toISOString(),
          };
          set({ scopeTargetStrategy: copy.id });
          dispatch(
            { type: "upsertStrategy", strategy: copy },
            { type: "setActiveStrategy", id: copy.id },
          );
        },
        renameStrategy: (id, name) => dispatch({ type: "renameStrategy", id, name }),

        /**
         * Assignment writes land when the server answers, not on the click.
         *
         * The optimistic replay cannot fingerprint a configuration — hashing
         * is async and the reducer is not — so it declines the write rather
         * than storing one it cannot stamp. The snapshot that comes back
         * carries the server's fingerprint. Same shape as evidence writes in
         * Master 04C.3, and for the same reason.
         */
        assignAccount: (strategyId, accountId) => {
          const strategy = get().strategies.find((x) => x.id === strategyId);
          if (!strategy) return;
          const at = new Date().toISOString();
          dispatch({
            type: "upsertAssignment",
            assignment: {
              id: newId("asg"),
              strategyId,
              accountId,
              config: configFromStrategy(strategy),
              enabled: true,
              createdAt: at,
              updatedAt: at,
            },
          });
        },
        unassignAccount: (assignmentId) => dispatch({ type: "removeAssignment", id: assignmentId }),
        setAssignmentConfig: (assignmentId, patch) => {
          const current = (get().assignments ?? []).find((a) => a.id === assignmentId);
          if (!current) return;
          dispatch({
            type: "upsertAssignment",
            assignment: {
              ...current,
              // Deep-copied before the patch lands, so editing this
              // assignment can never reach another one's arrays.
              config: { ...cloneConfig(current.config), ...patch },
              updatedAt: new Date().toISOString(),
            },
          });
        },
        setAssignmentEnabled: (assignmentId, enabled) =>
          dispatch({ type: "setAssignmentEnabled", id: assignmentId, enabled }),
        removeStrategy: (id) => {
          const next = get().strategies.filter((x) => x.id !== id);
          if (get().scopeTargetStrategy === id) set({ scopeTargetStrategy: next[0]?.id ?? "" });
          dispatch({ type: "removeStrategy", id });
        },

        /* --- risk ------------------------------------------------- */
        setDefaults: (patch) => dispatch({ type: "setDefaults", patch }),
        setNewsPolicy: (policy) => dispatch({ type: "setNewsPolicy", policy }),
        setOverride: (kind, key, patch) => dispatch({ type: "setOverride", kind, key, patch }),
        clearOverrideField: (kind, key, field) =>
          dispatch({ type: "clearOverrideField", kind, key, field }),
        clearScope: (kind, key) => dispatch({ type: "clearScope", kind, key }),

        /* --- positions -------------------------------------------- */
        closePosition: (id) => dispatch({ type: "closePosition", id }),
        closeAllPositions: (accountId) => dispatch({ type: "closeAllPositions", accountId }),
        modifyPosition: (id, patch) => dispatch({ type: "modifyPosition", id, patch }),

        /* --- bot and journal -------------------------------------- */
        setBotState: (state, note) =>
          dispatch({ type: "setBotState", state, note, accountId: get().selectedAccountId }),
        setEngineBinding: (bound) => dispatch({ type: "setEngineBinding", bound }),
        logEvent: (eventType, severity, message, details, accountId, symbol, compliance) =>
          dispatch({
            type: "logEvent",
            eventType,
            severity,
            message,
            details,
            accountId,
            symbol,
            compliance,
          }),
        acknowledgeAlert: (id) => dispatch({ type: "acknowledgeAlert", id }),
        syncComplianceBreaches: (accountId, active, context) =>
          dispatch({ type: "syncComplianceBreaches", accountId, active, context }),
        resetDesk: () => dispatch({ type: "resetDesk" }),

        applySnapshot: (snapshot) => set({ ...snapshot, hydrated: true }),
      };
    },
    {
      name: "et-scalp",
      // Bumped whenever what is persisted changes shape. With no `migrate`
      // function zustand discards a store whose version does not match and
      // falls back to the defaults, which is the whole point here.
      //
      // 9: the desk moved to the server. Everything that trades — accounts,
      // strategies, rules, positions, the bot — now lives in a Durable Object
      // and is never written here. A browser that had already loaded the app
      // holds its own copy of all of it in localStorage, and would otherwise
      // go on showing those positions beside the real ones.
      version: 9,
      storage: createJSONStorage(() => localStorage),
      // The server render and the first client render both start from the
      // seed. Persisted settings are merged in after mount, which keeps
      // hydration deterministic.
      skipHydration: true,
      partialize: (s) => ({
        theme: s.theme,
        selectedSymbol: s.selectedSymbol,
        timeframe: s.timeframe,
        workspaceTab: s.workspaceTab,
        scopeKind: s.scopeKind,
        scopeTargetAccount: s.scopeTargetAccount,
        scopeTargetSymbol: s.scopeTargetSymbol,
        scopeTargetStrategy: s.scopeTargetStrategy,
        rightPanelOpen: s.rightPanelOpen,
        confirmSkips: s.confirmSkips,
      }),
    },
  ),
);

/* ----------------------------------------------------------- the server */

/**
 * Commands waiting to go out, and whether one is in flight.
 *
 * Sends are serialised rather than fired in parallel. A number field that
 * emits a command per keystroke would otherwise race three requests against
 * each other, and the desk would settle on whichever one the server finished
 * last rather than the one typed last.
 */
let queue: DeskCommand[] = [];
let sending = false;

/**
 * How many sends are outstanding.
 *
 * A poll that resolves while a command is in flight is describing the desk
 * from before that command, so applying it would briefly undo the click. The
 * poll is dropped instead; the next one is only a couple of seconds away.
 */
let inFlight = 0;

async function flush(): Promise<void> {
  if (sending || queue.length === 0) return;
  sending = true;
  inFlight += 1;
  const commands = queue;
  queue = [];

  try {
    const response = await fetch("/api/desk", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ commands }),
      cache: "no-store",
    });
    if (response.ok) {
      const snapshot = (await response.json()) as DeskSnapshot;
      // Only when nothing newer is already waiting. Typing into a field that
      // emits a command per keystroke queues the next one before this reply
      // lands, and this reply describes the desk one keystroke ago — applying
      // it would put the older digit back under the cursor and eat the one
      // just typed.
      if (queue.length === 0) useDesk.getState().applySnapshot(snapshot);
    } else {
      console.warn(`[desk] command rejected (${response.status})`);
    }
  } catch {
    // Offline, or the Worker is down. The optimistic state stands until the
    // next poll replaces it, and the poll is what will surface the outage.
  } finally {
    inFlight -= 1;
    sending = false;
    if (queue.length > 0) void flush();
  }
}

function send(commands: DeskCommand[]): Promise<void> {
  queue.push(...commands);
  return flush();
}

/** Reads the desk from the server and replaces the local mirror with it. */
export async function syncDesk(): Promise<void> {
  if (inFlight > 0) return;
  try {
    const response = await fetch("/api/desk", { cache: "no-store" });
    if (!response.ok) return;
    const snapshot = (await response.json()) as DeskSnapshot;
    // Checked again: a command may have been sent while this was in the air.
    if (inFlight > 0) return;
    useDesk.getState().applySnapshot(snapshot);
  } catch {
    // Left to the next poll. The desk keeps showing its last known state,
    // which the feed badge already marks as stale once the quotes age out.
  }
}

/** Called once on mount: restore view preferences, then read the desk. */
export async function hydrateDesk(): Promise<void> {
  await useDesk.persist.rehydrate();
  await syncDesk();
  useDesk.setState({ hydrated: true });
}

