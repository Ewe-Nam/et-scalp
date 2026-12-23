import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { SimulatedPosition } from "@/lib/types";

/**
 * Master 04H.4. The dialog cannot send a size that is not one, and a stop on
 * its own sends no size. Nor can it send a stop that is not one, or clear one:
 * only what the operator changed is sent.
 *
 * Rendered to text, with the buttons called directly: no browser runs here.
 */

// The runner compiles JSX to `React.createElement`.
vi.stubGlobal("React", React);

import { strictNumber } from "../ui/Field";
import { ModifyDialog, ModifyView, planEdit } from "./ModifyDialog";

const position = {
  id: "p1", ticket: "T1", symbol: "EURUSD", direction: "long", status: "Open", lots: 0.5, entryPrice: 1.1, currentPrice: 1.1, stopLoss: 1.05,
} as SimulatedPosition;

type Node = React.ReactElement<Record<string, unknown> & { children?: React.ReactNode; footer?: React.ReactNode }>;
const flat = (n: React.ReactNode): Node[] =>
  React.Children.toArray(n).filter(React.isValidElement).flatMap((e) => {
    const el = e as Node;
    return [el, ...flat(el.props.children), ...flat(el.props.footer)];
  });

/** The dialog with `typed` in the size box, and what its buttons do. */
function dialog(typed: string, stopLoss = 1.05, over: Partial<SimulatedPosition> = {}) {
  const onSave = vi.fn();
  const setConfirming = vi.fn();
  const props = {
    position: { ...position, ...over }, stopLoss, lots: strictNumber(typed), setStopLoss: vi.fn(), setLots: vi.fn(), setConfirming, onClose: vi.fn(), onSave,
  };
  const html = renderToStaticMarkup(React.createElement(ModifyView, { ...props, confirming: false }));
  const review = /<button[^>]*>Review change/.exec(html)?.[0] ?? "";
  const confirm = flat(ModifyView({ ...props, confirming: true })).find((e) => "onConfirm" in e.props);
  return {
    html,
    blocked: / disabled=""/.test(review),
    apply: () => {
      (confirm?.props.onConfirm as () => void)();
      return onSave.mock.calls;
    },
  };
}

describe("a size that is not one", () => {
  it.each(["", "   ", "abc", "0,5", "1e5", "0x10", "5 lots", "Infinity", "NaN", ".", "-", "0", "0.009", "-0.5"])(
    "blocks the review of %j and says why",
    (typed) => {
      const d = dialog(typed);
      expect(d.blocked).toBe(true);
      expect(d.html).toContain("Enter the size as a number of at least 0.01 lots");
      expect(d.html).toContain('aria-invalid="true"');
      // Even past the button, no size goes out.
      expect(d.apply()).toEqual([[{}]]);
    },
  );
});

describe("a valid size", () => {
  it.each([["0.01", 0.01], ["0.25", 0.25], [" 1.5 ", 1.5], [".5000001", 0.5000001], ["2.", 2]])(
    "%j can be reviewed and is sent",
    (typed, lots) => {
      const d = dialog(typed);
      expect(d.blocked).toBe(false);
      expect(d.html).not.toContain("Enter the size");
      expect(d.html).not.toContain("aria-invalid");
      expect(d.apply()).toEqual([[{ lots }]]);
    },
  );
});

describe("a stop on its own", () => {
  it("can be reviewed and carries no size at all", () => {
    const d = dialog("0.5", 1.06);
    expect(d.blocked).toBe(false);
    const [[patch]] = d.apply();
    expect(patch).toEqual({ stopLoss: 1.06 });
    expect(Object.hasOwn(patch as object, "lots")).toBe(false);
  });

  it("is still possible when the stored size is itself unusable", () => {
    expect(planEdit({ ...position, lots: 0.004 }, 1.06, 0.004)).toMatchObject({ invalidSize: false, patch: { stopLoss: 1.06 } });
  });

  it("is still held to the losing side of the price", () => {
    expect(dialog("0.5", 1.2).blocked).toBe(true);
    expect(planEdit({ ...position, direction: "short" }, 1.2, 0.5).invalidStop).toBe(false);
  });
});

describe("a stop box that is cleared or unreadable", () => {
  it.each(["", "   ", "abc", "1,05", "1e0", "-"])("%j cannot be reviewed, and sends no stop", (typed) => {
    const d = dialog("0.5", strictNumber(typed));
    expect(d.blocked).toBe(true);
    expect(d.html).toContain("stop cannot be removed here");
    // Even past the button, nothing about the stop goes out.
    expect(d.apply()).toEqual([[{}]]);
    expect(dialog("0.2", strictNumber(typed)).apply()).toEqual([[{ lots: 0.2 }]]);
  });

  it.each([0, -1])("%d is not a stop either", (stop) => {
    expect(dialog("0.5", stop).blocked).toBe(true);
    expect(dialog("0.5", stop, { direction: "short" }).blocked).toBe(true);
  });
});

describe("a size on its own", () => {
  it("leaves the stop alone, even one the price has already reached", () => {
    const d = dialog("0.2", 1.05, { currentPrice: 1.04 });
    expect(d.blocked).toBe(false);
    expect(d.apply()).toEqual([[{ lots: 0.2 }]]);
  });

  it("can be reduced on a position that has no stop, and a stop can be added", () => {
    expect(dialog("0.2", NaN, { stopLoss: null })).toMatchObject({ blocked: false });
    expect(dialog("0.2", NaN, { stopLoss: null }).apply()).toEqual([[{ lots: 0.2 }]]);
    expect(dialog("0.5", 1.02, { stopLoss: null }).apply()).toEqual([[{ stopLoss: 1.02 }]]);
  });
});

it("opens on the position's own figures, ready to review", () => {
  const html = renderToStaticMarkup(React.createElement(ModifyDialog, { position, onClose: () => {}, onSave: () => {} }));
  expect(html).toContain('value="1.05"');
  expect(html).toContain('value="0.5"');
  expect(html).not.toContain('disabled=""');
  expect(renderToStaticMarkup(React.createElement(ModifyDialog, { position: null, onClose: () => {}, onSave: () => {} }))).toBe("");
});
