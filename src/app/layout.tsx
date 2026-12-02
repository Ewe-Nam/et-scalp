import type { Metadata, Viewport } from "next";
// Imported as modules so the bundler copies the .woff2 files and rewrites the
// url() references. Importing them from globals.css does neither.
import "@fontsource-variable/ibm-plex-sans";
import "@fontsource/ibm-plex-mono/400.css";
import "@fontsource/ibm-plex-mono/600.css";
import "./globals.css";

export const metadata: Metadata = {
  title: "ET Scalp — Paper Trading Control Center",
  description:
    "Configure, monitor and review simulated scalping-bot activity across multiple broker accounts. Paper trading only — real order execution is disabled.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#eef1f5" },
    { media: "(prefers-color-scheme: dark)", color: "#080b10" },
  ],
};

/** Applies the persisted theme before first paint to avoid a flash. */
const THEME_SCRIPT = `(function(){try{var raw=localStorage.getItem('et-scalp');var t='dark';if(raw){var p=JSON.parse(raw);if(p&&p.state&&p.state.theme)t=p.state.theme;}document.documentElement.setAttribute('data-theme',t);}catch(e){document.documentElement.setAttribute('data-theme','dark');}})();`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" data-theme="dark" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      {/*
        The desk chrome is NOT applied here. It lives in the (desk) route
        group's layout, which also guards those routes, so the sign-in page can
        render on its own without a navigation rail to a desk you cannot reach.
      */}
      <body className="min-h-screen antialiased">{children}</body>
    </html>
  );
}
