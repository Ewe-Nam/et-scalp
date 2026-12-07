"use client";

import { useEffect } from "react";

/**
 * The last-resort boundary, for a throw in the root layout itself.
 *
 * This replaces the whole document, so it renders its own `<html>` and
 * `<body>` — and so the app's stylesheet, which the root layout imports, is
 * not applied. Everything here is therefore styled inline, with one small
 * stylesheet for the colour scheme, rather than with the app's tokens: a page
 * shown because the layout failed cannot depend on the layout having worked.
 *
 * Ordinary page errors never reach here. `(desk)/error.tsx` catches those and
 * keeps the desk chrome up.
 */
export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("[app] root error", error);
  }, [error]);

  return (
    <html lang="en">
      <body
        style={{
          margin: 0,
          minHeight: "100vh",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          padding: "24px",
          background: "var(--bg)",
          color: "var(--fg)",
          fontFamily:
            'ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif',
        }}
      >
        <style>{`
          :root { color-scheme: dark light; --bg: #080b10; --surface: #12161b; --fg: #e6eaef; --muted: #96a1ae; --line: #2a323b; }
          @media (prefers-color-scheme: light) {
            :root { --bg: #eef1f5; --surface: #ffffff; --fg: #11161b; --muted: #576270; --line: #dfe4ea; }
          }
        `}</style>
        <main
          style={{
            width: "100%",
            maxWidth: "460px",
            background: "var(--surface)",
            border: "1px solid var(--line)",
            borderRadius: "16px",
            padding: "24px",
          }}
        >
          <h1 style={{ margin: 0, fontSize: "16px", fontWeight: 600, letterSpacing: "-0.01em" }}>
            ET Scalp could not start
          </h1>
          <p style={{ margin: "10px 0 0", fontSize: "13px", lineHeight: 1.6, color: "var(--muted)" }}>
            The application failed before any of the desk could be drawn. Reloading usually clears
            it. If it does not, the error detail below is what to report.
          </p>
          <p style={{ margin: "14px 0 0", fontSize: "13px", lineHeight: 1.6, color: "var(--muted)" }}>
            The simulation runs on the server, not in this tab, so nothing about the desk&rsquo;s
            state was affected by this.
          </p>
          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", marginTop: "18px" }}>
            <button
              type="button"
              onClick={reset}
              style={{
                font: "inherit",
                fontSize: "13px",
                fontWeight: 500,
                padding: "9px 14px",
                borderRadius: "8px",
                border: "1px solid transparent",
                background: "#2d6287",
                color: "#eaf3fa",
                cursor: "pointer",
              }}
            >
              Try again
            </button>
            <button
              type="button"
              onClick={() => window.location.reload()}
              style={{
                font: "inherit",
                fontSize: "13px",
                fontWeight: 500,
                padding: "9px 14px",
                borderRadius: "8px",
                border: "1px solid var(--line)",
                background: "transparent",
                color: "var(--fg)",
                cursor: "pointer",
              }}
            >
              Reload the page
            </button>
          </div>
          <pre
            style={{
              margin: "18px 0 0",
              padding: "10px 12px",
              borderRadius: "8px",
              border: "1px solid var(--line)",
              background: "var(--bg)",
              color: "var(--muted)",
              fontSize: "11px",
              lineHeight: 1.6,
              fontFamily: 'ui-monospace, "SFMono-Regular", Menlo, monospace',
              whiteSpace: "pre-wrap",
              wordBreak: "break-word",
              maxHeight: "160px",
              overflow: "auto",
            }}
          >
            {error.message || "No message was attached to the error."}
            {error.digest ? `\n\nDigest: ${error.digest}` : ""}
          </pre>
          <p style={{ margin: "14px 0 0", fontSize: "11.5px", color: "var(--muted)" }}>
            Paper trading only. No real orders are placed by this application.
          </p>
        </main>
      </body>
    </html>
  );
}
