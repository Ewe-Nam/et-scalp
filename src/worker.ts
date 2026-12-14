/**
 * The Worker's entry.
 *
 * vinext normally is the entry — `vinext/server/fetch-handler` re-exports the
 * virtual module it builds from `src/app`. A Durable Object class has to be an
 * export of the Worker that defines it, though, and a class cannot be added to
 * a module inside a package. So this file is the entry instead, and forwards
 * everything vinext exports untouched.
 *
 * Nothing else belongs here. Bindings are read with `import { env } from
 * "cloudflare:workers"` wherever they are needed, which is why there is no
 * `fetch(request, env)` wrapper below.
 */
import handler from "vinext/server/fetch-handler";
import { withSecurityHeaders } from "./lib/http/security-headers";

export * from "vinext/server/fetch-handler";
export { DeskBot } from "./lib/desk/bot";

/**
 * vinext's handler, with the desk's security headers on everything it
 * returns.
 *
 * Here rather than in middleware or a route because this is the only point
 * every response passes through — pages, API routes, Better Auth's own
 * endpoints and the static assets alike. A policy applied anywhere narrower
 * is a policy with a gap in it.
 *
 * The rest of the handler is forwarded by spreading it, so anything vinext
 * adds later — a `scheduled`, a `queue` — keeps working without this file
 * having to know about it.
 */
export default {
  ...handler,
  async fetch(...args: Parameters<typeof handler.fetch>): Promise<Response> {
    return withSecurityHeaders(await handler.fetch(...args));
  },
};
