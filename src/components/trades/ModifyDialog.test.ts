import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { SimulatedPosition } from "@/lib/types";

/**
 * Master 04H.4. The dialog cannot send a size that is not one, and a stop on
 * its own sends no size.
 *
 * Rendered to text, with the buttons called directly: no browser runs here.
 */

// The runner compiles JSX to `React.createElement`.
vi.stubGlobal("React", React);

import { strictNumber } from "../ui/Field";
import { ModifyDialog, ModifyView, planEdit } from "./ModifyDialog";

const position = {
  id: "p1", ticket: "T1", symbol: "EURUSD", direction: "long", lots: 0.5, entryPrice: 1.1, currentPrice: 1.1, stopLoss: 1.05,
} as SimulatedPosition;

type Node = React.ReactElement<Record<string, unknown> & { children?: React.ReactNode; footer?: React.ReactNode }>;
const flat = (n: React.ReactNode): Node[] =>
  React.Children.toArray(n).filter(React.isValidElement).flatMap((e) => {
    const el = e as Node;
    return [el, ...flat(el.props.children), ...flat(el.props.footer)];
  });

/** The dialog with `typed` in the size box, and what its buttons do. */
function dialog(typed: string, stopLoss = 1.05) {
  const onSave = vi.fn();
  const setConfirming = vi.fn();
  const props = {
    position, stopLoss, lots: strictNumber(typed), setStopLoss: vi.fn(), setLots: vi.fn(), setConfirming, onClose: vi.fn(), onSave,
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
      expect(d.apply()).toEqual([[{ stopLoss: 1.05 }]]);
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
      expect(d.apply()).toEqual([[{ stopLoss: 1.05, lots }]]);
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

it("opens on the position's own figures, ready to review", () => {
  const html = renderToStaticMarkup(React.createElement(ModifyDialog, { position, onClose: () => {}, onSave: () => {} }));
  expect(html).toContain('value="1.05"');
  expect(html).toContain('value="0.5"');
  expect(html).not.toContain('disabled=""');
  expect(renderToStaticMarkup(React.createElement(ModifyDialog, { position: null, onClose: () => {}, onSave: () => {} }))).toBe("");
});
