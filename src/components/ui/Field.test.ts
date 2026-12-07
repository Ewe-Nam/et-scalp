import { describe, expect, it } from "vitest";
import { syncFieldText } from "./Field";

/**
 * The number field's one piece of logic with teeth.
 *
 * It runs during render and sets state when it finds the prop and the box
 * disagreeing, which makes "do they disagree?" a question the whole page
 * depends on: an answer of "always" is a render loop, and React aborts a
 * render loop by throwing. The app had no error boundary at the time, so that
 * throw took the page down to "This page couldn't load" the moment anyone
 * cleared a number field in order to type a new figure into it. There is a
 * boundary now, but it would only contain the damage; this keeps it from
 * happening.
 *
 * An empty box is NaN, and NaN is not equal to itself. That is the whole bug,
 * and the first case below is the whole regression test.
 */
describe("an empty box", () => {
  it("agrees with itself, so the render loop never starts", () => {
    expect(syncFieldText(NaN, NaN, "").adopt).toBe(false);
  });

  it("is still empty after the prop catches up to it", () => {
    expect(syncFieldText(NaN, 45, "")).toEqual({ adopt: true, text: "" });
  });
});

describe("while a number is being typed", () => {
  it("leaves a trailing decimal point alone", () => {
    // "1." parses to 1, which is what the parent now holds, so there is
    // nothing to correct and the point survives to be typed after.
    expect(syncFieldText(1, 0, "1.")).toEqual({ adopt: true, text: "1." });
  });

  it("leaves a trailing zero alone", () => {
    expect(syncFieldText(1.5, 1, "1.50")).toEqual({ adopt: true, text: "1.50" });
  });

  it("does not disturb the box when the prop has not moved", () => {
    expect(syncFieldText(45, 45, "45").adopt).toBe(false);
  });
});

describe("when the value is changed from outside", () => {
  it("adopts it - a preset applied, a draft reset", () => {
    expect(syncFieldText(55, 28, "28")).toEqual({ adopt: true, text: "55" });
  });

  it("clears the box when the value becomes unusable", () => {
    expect(syncFieldText(NaN, 10, "10")).toEqual({ adopt: true, text: "" });
  });

  it("fills an empty box once a real value arrives", () => {
    expect(syncFieldText(500, NaN, "")).toEqual({ adopt: true, text: "500" });
  });
});
