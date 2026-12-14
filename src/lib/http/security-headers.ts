/**
 * The security headers every response from this Worker carries.
 *
 * One place, applied at the Worker's entry, so the app's pages, the API
 * routes, the auth endpoints and the static assets are all covered by the
 * same policy and none of them can be forgotten. Nothing here depends on the
 * request's path: a header that applies only to some responses is a header
 * somebody will eventually route around.
 *
 * ## What the policy is built against
 *
 * The deployed page was read before this was written. It loads **no external
 * origin at all** — every script and stylesheet is same-origin under
 * `/_next/static/` — so the fetch directives are `'self'` and nothing else.
 * There is no CDN to allow, no font host, no analytics beacon.
 *
 * ## The two `'unsafe-inline'`s, and why they are here
 *
 * `script-src` carries `'unsafe-inline'` because the framework inlines six
 * `<script>` blocks into every page: the React Server Components flight data
 * and the hydration bootstrap. The clean answer is a per-response nonce, and
 * this build cannot produce one — the HTML is rendered inside vinext, which
 * exposes no hook for injecting a nonce into the tags it writes, and the
 * Worker sees the response only after it is built. Rewriting the rendered
 * HTML here to insert nonces would mean parsing every page on every request to
 * win a directive that `strict-dynamic` would still undo for the loader. So
 * the directive is honest about what it permits rather than carrying a nonce
 * that does nothing.
 *
 * `style-src` carries it because fourteen components set `style={{…}}`,
 * including `global-error.tsx`, which must render when the rest of the app
 * has failed and so cannot depend on a stylesheet loading.
 *
 * What those two do *not* weaken is worth saying plainly: `default-src`,
 * `connect-src`, `img-src`, `font-src`, `form-action` and `base-uri` are all
 * `'self'`, `object-src` and `frame-src` are `'none'`, and `frame-ancestors`
 * is `'none'`. An injected inline script still cannot reach another origin,
 * cannot retarget a form, cannot move the document base, and cannot be framed
 * into a clickjacking overlay.
 *
 * ## Deliberately omitted
 *
 * - **`preload` on HSTS.** The desk is served from a `workers.dev` subdomain.
 *   Submitting that apex to the preload list is not ours to do and would bind
 *   every other Worker on it.
 * - **`Cross-Origin-Embedder-Policy`.** It buys cross-origin isolation, which
 *   this app has no use for — no `SharedArrayBuffer`, no precise timers — and
 *   it breaks any later embed for nothing.
 * - **`X-XSS-Protection`.** Retired in every current browser, and its filter
 *   was itself a vulnerability. A CSP is the replacement.
 */

export const SECURITY_HEADERS: ReadonlyArray<readonly [string, string]> = [
  [
    "Content-Security-Policy",
    [
      "default-src 'self'",
      "base-uri 'self'",
      "form-action 'self'",
      "frame-ancestors 'none'",
      "object-src 'none'",
      "frame-src 'none'",
      "script-src 'self' 'unsafe-inline'",
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: blob:",
      "font-src 'self' data:",
      "connect-src 'self'",
      "manifest-src 'self'",
      "worker-src 'self' blob:",
      "upgrade-insecure-requests",
    ].join("; "),
  ],
  // Two years, subdomains included. The desk is HTTPS-only in every
  // environment that is not loopback.
  ["Strict-Transport-Security", "max-age=63072000; includeSubDomains"],
  ["X-Content-Type-Options", "nosniff"],
  // The desk links nowhere off-origin, so there is no referrer anyone outside
  // needs. Same-origin keeps the path — which can name a desk — at home.
  ["Referrer-Policy", "same-origin"],
  [
    "Permissions-Policy",
    [
      "accelerometer=()",
      "camera=()",
      "display-capture=()",
      "geolocation=()",
      "gyroscope=()",
      "magnetometer=()",
      "microphone=()",
      "payment=()",
      "usb=()",
      "interest-cohort=()",
    ].join(", "),
  ],
  // `frame-ancestors` above is the real control; this is the same answer for
  // anything too old to read a CSP.
  ["X-Frame-Options", "DENY"],
  ["Cross-Origin-Opener-Policy", "same-origin"],
];

/**
 * Return `response` with the policy applied.
 *
 * Headers already set by the application win. Nothing in the app sets any of
 * these today, but a route that one day needs its own — a deliberately
 * embeddable page, say — should be able to say so in the place that renders
 * it rather than by editing this list.
 *
 * A 101 or 304 carries no headers that may be rewritten, so those pass
 * through untouched.
 */
export function withSecurityHeaders(response: Response): Response {
  if (response.status === 101 || response.status === 304) return response;

  const headers = new Headers(response.headers);
  for (const [name, value] of SECURITY_HEADERS) {
    if (!headers.has(name)) headers.set(name, value);
  }

  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}
