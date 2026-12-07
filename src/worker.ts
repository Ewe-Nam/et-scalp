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

export * from "vinext/server/fetch-handler";
export { DeskBot } from "./lib/desk/bot";
export default handler;
