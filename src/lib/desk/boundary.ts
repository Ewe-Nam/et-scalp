/**
 * The Durable Object's outermost error boundary.
 *
 * A Durable Object that throws does not hand its caller an HTTP 500. The
 * exception travels back across the stub and is re-thrown inside the Worker,
 * so a route checking `response.ok` never runs: the operator gets an opaque
 * 500 from the platform with nothing behind it, and the route's own carefully
 * worded failure path is dead code. That was observed against the deployed
 * Worker, not reasoned about.
 *
 * So the object catches everything itself and answers. This lives outside the
 * class because `bot.ts` imports `cloudflare:workers` and cannot be loaded in
 * a plain test run — and a boundary nobody can test is a boundary nobody
 * should trust.
 *
 * It deliberately cannot tell one failure apart from another. Whether the
 * object failed to initialise, failed to read its owner out of storage,
 * failed to write, or threw while deciding a proposal, the answer is the
 * same: a stable error name, no detail, and a log line for whoever has to go
 * and look. Expected refusals never reach here — a malformed request, an
 * unbound desk, a risk limit that binds are all decided below and keep their
 * own meaningful statuses.
 */

/**
 * What the failing request was, for the log only. Never returned.
 *
 * This holds the raw `url`, not a parsed path, and the reason is the whole
 * point of the boundary. `new URL(request.url)` can throw, and an argument is
 * evaluated before the call it is an argument to -- so parsing the URL to
 * build this context would happen *outside* the boundary meant to catch it.
 * The parse is done in here instead, where it is already guarded.
 */
export interface DeskRequestContext {
  method: string;
  url: string;
}

/**
 * The path, for the log line.
 *
 * Guarded on its own because it runs inside the catch block: a throw there
 * would escape the boundary and produce the opaque platform 500 this module
 * exists to prevent, which would be a sorry way to fail while reporting a
 * failure.
 */
function pathFor(url: string): string {
  try {
    return new URL(url).pathname;
  } catch {
    return "<unparseable>";
  }
}

/** The single body an unexpected desk failure produces. */
export const DESK_ERROR_BODY = { error: "desk-error" } as const;

/**
 * Run `handler`, and turn anything it throws into a response.
 *
 * The returned body carries no message, no stack and nothing about the
 * proposal: an engine learns that the desk could not complete the operation,
 * and nothing else. The 500 is what lets the calling route reach its own
 * `desk-unavailable` branch and tell the agent the outcome is *unknown*
 * rather than rejected.
 */
export async function deskBoundary(
  context: DeskRequestContext,
  handler: () => Promise<Response>,
  log: (message: string, detail: unknown) => void = console.error,
): Promise<Response> {
  try {
    return await handler();
  } catch (error) {
    log("[desk] request failed", {
      method: context.method,
      path: pathFor(context.url),
      // The message, for an operator reading logs. Not returned to anyone.
      error: error instanceof Error ? `${error.name}: ${error.message}` : String(error),
    });
    return new Response(JSON.stringify(DESK_ERROR_BODY), {
      status: 500,
      headers: { "content-type": "application/json; charset=utf-8" },
    });
  }
}
