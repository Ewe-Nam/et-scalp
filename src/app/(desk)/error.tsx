"use client";

import { useEffect } from "react";
import { Button } from "@/components/ui/Button";

/**
 * The boundary for everything inside the desk chrome.
 *
 * It sits below `(desk)/layout`, so when a page throws, the shell above it
 * stays mounted: the top bar, the navigation, the bot controls and the risk
 * rail are all still there and still live. Only the page content is replaced
 * by this.
 *
 * Without it, a throw anywhere in a desk page escaped to the framework's own
 * global handler, which replaces the entire document with a generic "This page
 * couldn't load". That is what an operator saw the first time a number field
 * was cleared in order to type a new figure into it.
 */
export default function DeskError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    // The boundary swallows the throw, so without this the stack never reaches
    // the console and there is nothing to report a bug with.
    console.error("[desk] page error", error);
  }, [error]);

  return (
    <div className="flex min-h-[60vh] items-center justify-center p-6">
      <div className="w-full max-w-lg rounded-2xl border border-line bg-surface p-6 shadow-[var(--shadow-pop)]">
        <div className="flex items-start gap-3">
          <span
            aria-hidden
            className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-warn/30 bg-warn-soft text-warn"
          >
            <svg viewBox="0 0 16 16" className="h-4 w-4">
              <path
                d="M8 4.5v4M8 11.2v.3"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
              />
              <circle cx="8" cy="8" r="6.2" fill="none" stroke="currentColor" strokeWidth="1.2" />
            </svg>
          </span>
          <div className="min-w-0">
            <h1 className="text-[15px] font-semibold tracking-tight text-fg">
              This screen stopped drawing
            </h1>
            <p className="mt-1.5 text-[12.5px] leading-relaxed text-muted">
              Something in this page threw an error while rendering. The rest of the desk around it
              is untouched, and you can move to another screen using the navigation.
            </p>
          </div>
        </div>

        {/*
          Accurate since the trading loop moved into the Durable Object: the
          desk's state, its open positions and its journal live on the server
          and are driven by the server's own clock. A browser that fails to
          draw does not pause, close or lose any of it.
        */}
        <p className="mt-4 rounded-lg border border-line bg-surface-2 px-3 py-2.5 text-[12px] leading-relaxed text-muted">
          The simulation itself runs on the server, not in this tab. The bot, any open simulated
          positions and the journal carried on through this and are unaffected. Nothing was closed
          and nothing was lost.
        </p>

        <div className="mt-4 flex flex-wrap items-center gap-2">
          <Button variant="primary" onClick={reset}>
            Try this screen again
          </Button>
          <Button onClick={() => window.location.reload()}>Reload the page</Button>
        </div>

        <details className="mt-4 group">
          <summary className="cursor-pointer list-none text-[11.5px] text-subtle transition hover:text-fg">
            Error detail
          </summary>
          <pre className="mt-2 max-h-40 overflow-auto whitespace-pre-wrap break-words rounded-lg border border-line bg-surface-2 px-3 py-2.5 font-mono text-[11px] leading-relaxed text-muted">
            {error.message || "No message was attached to the error."}
            {error.digest ? `\n\nDigest: ${error.digest}` : ""}
          </pre>
          <p className="mt-2 text-[11px] leading-relaxed text-subtle">
            The full stack is in the browser console.
          </p>
        </details>
      </div>
    </div>
  );
}
