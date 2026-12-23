import { mkdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { build, type Plugin } from "esbuild";

const { Miniflare, Response, convertV4MiniflareOptions } = createRequire(import.meta.url)("miniflare") as typeof import("miniflare");
const root = fileURLToPath(new URL("../../", import.meta.url));

/** What a bundle changes from the shipped source. Nothing else is replaced. */
export interface Variant {
  /** No strategy is approved, so entries need the project's own test approvals. False keeps the real, empty list. */
  testApprovals: boolean;
  /** Control: a build in which the desk-wide limit always says yes. */
  noLimit?: boolean;
}

async function bundle(v: Variant): Promise<string> {
  const swap: Plugin = {
    name: "swap",
    setup(b) {
      if (v.testApprovals) {
        b.onResolve({ filter: /\/(approvals|entry-rules)$/ }, (a) => ({
          path: `${root}src/lib/strategy/${a.path.split("/").pop()}-fixture.ts`,
        }));
      }
      if (v.noLimit) b.onLoad({ filter: /desk-limit\.ts$/ }, () => ({ contents: "export const overDeskLimit = () => false;", loader: "ts" }));
    },
  };
  const out = await build({
    entryPoints: [`${root}integration/six-positions/worker.ts`], bundle: true, write: false, format: "esm", target: "esnext",
    platform: "neutral", mainFields: ["module", "main"], external: ["cloudflare:*", "node:*"], plugins: [swap], tsconfig: `${root}tsconfig.json`,
  });
  return out.outputFiles[0].text;
}

/** The Worker date and flags the app ships with, read from its own config. */
const config = readFileSync(`${root}cloudflare.config.ts`, "utf8");
export const COMPATIBILITY_DATE = /compatibilityDate: "([^"]+)"/.exec(config)![1];

export class Runtime {
  /** Middle price of gold on the stand-in feed. */
  gold = 3750;
  private constructor(private mf: InstanceType<typeof Miniflare>) {}

  static async start(v: Variant, folder: string): Promise<Runtime> {
    mkdirSync(folder, { recursive: true });
    const self: { rt?: Runtime } = {};
    const quote = (instrument: string, mid: number, half: number, places: number) => ({
      instrument, time: String(Date.now() / 1000), tradeable: true,
      bids: [{ price: (mid - half).toFixed(places) }], asks: [{ price: (mid + half).toFixed(places) }],
    });
    const mf = new Miniflare(convertV4MiniflareOptions({
      modules: true, script: await bundle(v), compatibilityDate: COMPATIBILITY_DATE, compatibilityFlags: ["nodejs_compat"],
      // workers.dev, where the app runs, has no working Cache API either.
      cacheAPI: false, resourcePersistencePath: folder,
      durableObjects: {
        DESK: { className: "Desk", useSQLite: true }, WATCHED: { className: "WatchedDesk", useSQLite: true },
        SLOW: { className: "SlowDesk", useSQLite: true }, SLOW_UNLOCKED: { className: "SlowUnlockedDesk", useSQLite: true },
        UNLOCKED: { className: "UnlockedDesk", useSQLite: true },
      },
      d1Databases: ["DB"], bindings: { OANDA_API_TOKEN: "test-only", OANDA_ACCOUNT_ID: "test-only" },
      // Every outbound request ends here. Nothing leaves this computer.
      outboundService: async (request) => {
        const { pathname } = new URL(request.url);
        if (pathname.endsWith("/instruments")) return Response.json({ instruments: [{ name: "XAU_USD", displayPrecision: 3 }] });
        if (pathname.endsWith("/pricing")) return Response.json({ prices: [quote("XAU_USD", self.rt!.gold, 0.1, 3)] });
        if (pathname.endsWith("/candles")) return self.rt!.mf.dispatchFetch("http://test/candles");
        return new Response("not available in this test", { status: 503 });
      },
    }));
    self.rt = new Runtime(mf);
    const db = await mf.getD1Database("DB");
    for (const sql of readFileSync(`${root}drizzle/0001_desk_journal.sql`, "utf8").split("--> statement-breakpoint")) {
      await db.prepare(sql.replace(/^--.*$/gm, "").trim()).run();
    }
    return self.rt;
  }

  async call(path: string, body?: unknown): Promise<{ status: number; body: unknown }> {
    const r = await this.mf.dispatchFetch(`http://test/${path}`, body === undefined ? {} : { method: "POST", body: JSON.stringify(body) });
    const text = await r.text();
    try { return { status: r.status, body: JSON.parse(text) }; } catch { return { status: r.status, body: text }; }
  }

  async journalled(type: string): Promise<number> {
    const db = await this.mf.getD1Database("DB");
    return (await db.prepare("SELECT count(*) AS n FROM desk_journal WHERE type = ?").bind(type).first<{ n: number }>())!.n;
  }

  stop = (): Promise<void> => this.mf.dispose();
}
