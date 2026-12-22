import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

/** What the operator reads when a valuation is frozen. Rendered to text. */

const NOW = Date.UTC(2026, 11, 21, 18, 0, 0);
const state = vi.hoisted(() => ({ positions: [] as unknown[], feed: {} as Record<string, unknown> }));
vi.mock("@/lib/store/useDesk", () => ({ useDesk: (pick: (s: typeof state) => unknown) => pick(state) }));
vi.mock("@/lib/store/clock", () => ({ useNow: () => NOW }));

// The runner compiles JSX to `React.createElement`.
vi.stubGlobal("React", React);

import { FeedBadge } from "../shell/FeedBadge";
import { FrozenTag } from "./FrozenTag";

const position = (accountId: string, symbol: string, frozen: boolean) => ({
  accountId, symbol, status: "Open",
  ...(frozen ? { unmanaged: { reason: "quote-stale", since: NOW - 180_000, told: true } } : {}),
});
const tag = (accountId?: string) => renderToStaticMarkup(React.createElement(FrozenTag, { accountId }));
const badge = () => renderToStaticMarkup(React.createElement(FeedBadge));

beforeEach(() => {
  state.positions = [position("a", "XAUUSD", true), position("b", "EURUSD", false)];
  state.feed = { status: "live", source: "Test", fetchedAt: NOW - 2_000, unsupported: [], quotes: {} };
});

describe("a frozen valuation on screen", () => {
  it("is marked beside the account it affects, with its age, and not beside others", () => {
    expect(tag("a")).toMatch(/1 position\(s\) in XAUUSD at the last valid price, from 3m ago.*Last known/);
    expect(tag("b")).toBe("");
    expect(tag()).toContain("Last known");
  });

  it("stops the top bar from reading as fully live", () => {
    expect(badge()).toContain("Partly held");
    state.positions = [position("a", "XAUUSD", false)];
    expect(badge()).toContain("Market");
    expect(tag("a")).toBe("");
  });
});
