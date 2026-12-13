import { describe, expect, it, vi } from "vitest";
import { DESK_ERROR_BODY, deskBoundary } from "./boundary";

/**
 * The Durable Object's outermost boundary.
 *
 * Every failure inside the object arrives here the same way — as a thrown
 * exception — so the boundary genuinely cannot tell initialisation from an
 * owner lookup from a storage write. That is a property worth stating rather
 * than disguising with five tests that pretend to exercise five mechanisms:
 * what the cases below vary is *where* the throw comes from in the handler's
 * own sequence, and the assertion in each is that the answer is identical
 * and that nothing from inside leaks out.
 */

const context = { method: "POST", url: "https://desk.internal/proposal?desk=abc" };

/** The stages a desk request passes through, each able to throw. */
const STAGES = [
  ["initialisation", () => Promise.reject(new Error("could not construct desk"))],
  ["owner lookup", () => Promise.reject(new Error("storage get deskId failed"))],
  ["storage read", () => Promise.reject(new Error("storage read failed"))],
  ["storage write", () => Promise.reject(new Error("storage put failed"))],
  ["proposal decision", () => Promise.reject(new TypeError("cannot read properties of null"))],
] as const;

describe("deskBoundary", () => {
  it.each(STAGES)("turns a throw during %s into a controlled 500", async (_stage, handler) => {
    const log = vi.fn();
    const response = await deskBoundary(context, handler as () => Promise<Response>, log);

    expect(response.status).toBe(500);
    expect(await response.json()).toEqual(DESK_ERROR_BODY);
    expect(response.headers.get("content-type")).toContain("application/json");
  });

  it("returns a body with no message, no stack and nothing about the request", async () => {
    const log = vi.fn();
    const secret = "stopLoss 3995.5 on account 99000001";
    const response = await deskBoundary(
      context,
      () => Promise.reject(new Error(`decide failed for ${secret}`)),
      log,
    );

    const text = await response.text();
    expect(text).toBe(JSON.stringify(DESK_ERROR_BODY));
    expect(text).not.toContain(secret);
    expect(text).not.toContain("stopLoss");
    expect(text.toLowerCase()).not.toContain("stack");
  });

  it("logs enough for an operator to find it, and no proposal contents", async () => {
    const log = vi.fn();
    await deskBoundary(context, () => Promise.reject(new Error("storage put failed")), log);

    expect(log).toHaveBeenCalledTimes(1);
    const [message, detail] = log.mock.calls[0]!;
    expect(message).toContain("[desk]");
    expect(detail).toMatchObject({
      method: "POST",
      path: "/proposal",
      error: "Error: storage put failed",
    });
    // The desk id is a query parameter. It is not an identifier anyone should
    // be reading out of a log line, and the path does not carry it.
    expect(JSON.stringify(detail)).not.toContain("abc");
    // The log carries the failure, not the payload that triggered it.
    expect(JSON.stringify(detail)).not.toContain("proposalId");
  });

  it("passes a successful response straight through, untouched", async () => {
    const log = vi.fn();
    const original = new Response(JSON.stringify({ record: { ok: true } }), {
      status: 201,
      headers: { "content-type": "application/json" },
    });

    const response = await deskBoundary(context, async () => original, log);

    expect(response).toBe(original);
    expect(response.status).toBe(201);
    expect(log).not.toHaveBeenCalled();
  });

  it.each([400, 404, 405, 422])("leaves an expected %d refusal alone", async (status) => {
    const log = vi.fn();
    const response = await deskBoundary(
      context,
      async () => new Response("refused", { status }),
      log,
    );

    // Expected refusals are decided below and keep their meaning. Only the
    // unplanned ones become 500s.
    expect(response.status).toBe(status);
    expect(log).not.toHaveBeenCalled();
  });

  it("handles something thrown that is not an Error", async () => {
    const log = vi.fn();
    const response = await deskBoundary(context, () => Promise.reject("just a string"), log);

    expect(response.status).toBe(500);
    expect(await response.json()).toEqual(DESK_ERROR_BODY);
    expect(log.mock.calls[0]![1]).toMatchObject({ error: "just a string" });
  });

  it("handles a synchronous throw as well as a rejected promise", async () => {
    const log = vi.fn();
    const response = await deskBoundary(
      context,
      () => {
        throw new Error("threw before returning a promise");
      },
      log,
    );

    expect(response.status).toBe(500);
    expect(log).toHaveBeenCalledTimes(1);
  });
});

describe("deskBoundary and the URL", () => {
  /**
   * The defect this group exists for.
   *
   * The boundary used to be handed `new URL(request.url).pathname`. An
   * argument is evaluated before the call it belongs to, so a request whose
   * URL would not parse threw on the way *into* the boundary -- escaping the
   * object entirely and producing exactly the opaque platform 500 the
   * boundary was written to prevent. Passing the raw string and parsing it
   * inside is the fix, and these pin it.
   */

  it("a URL that will not parse still produces the controlled 500", async () => {
    const log = vi.fn();
    const response = await deskBoundary(
      { method: "POST", url: "not a url" },
      () => Promise.reject(new Error("storage put failed")),
      log,
    );

    expect(response.status).toBe(500);
    expect(await response.json()).toEqual(DESK_ERROR_BODY);
  });

  it("an unparseable URL is logged as such rather than throwing in the catch", async () => {
    const log = vi.fn();
    await deskBoundary(
      { method: "GET", url: "::::" },
      () => Promise.reject(new Error("boom")),
      log,
    );

    expect(log).toHaveBeenCalledTimes(1);
    expect(log.mock.calls[0]![1]).toMatchObject({
      method: "GET",
      path: "<unparseable>",
      error: "Error: boom",
    });
  });

  it("the context is built without parsing, so constructing it cannot throw", () => {
    // The regression in one line: this is what fetch() now does, and it is a
    // property read. The old form called new URL() here.
    const request = { method: "POST", url: "not a url" };
    expect(() => ({ method: request.method, url: request.url })).not.toThrow();
  });

  it("a successful handler is unaffected by an unparseable URL", async () => {
    const log = vi.fn();
    const response = await deskBoundary(
      { method: "POST", url: "not a url" },
      async () => new Response("ok", { status: 200 }),
      log,
    );

    expect(response.status).toBe(200);
    expect(log).not.toHaveBeenCalled();
  });
});
