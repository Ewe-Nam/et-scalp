import { describe, expect, it } from "vitest";
import { SECURITY_HEADERS, withSecurityHeaders } from "./security-headers";

/**
 * The headers the Worker puts on everything it returns.
 *
 * A header policy is easy to write and easy to lose: one route that builds its
 * own `Response`, one directive loosened to fix a console warning, and the
 * protection is gone without a test failing anywhere. These pin the parts that
 * would be quiet if they broke.
 */

function headersOf(response: Response): Map<string, string> {
  return new Map([...response.headers].map(([k, v]) => [k.toLowerCase(), v]));
}

function applied(init: ResponseInit = {}) {
  return headersOf(withSecurityHeaders(new Response("hello", init)));
}

function csp(): Map<string, string> {
  const value = applied().get("content-security-policy")!;
  return new Map(
    value.split(";").map((part) => {
      const [name, ...rest] = part.trim().split(/\s+/);
      return [name, rest.join(" ")];
    }),
  );
}

describe("every header the audit asked for is present", () => {
  const required = [
    "content-security-policy",
    "strict-transport-security",
    "x-content-type-options",
    "referrer-policy",
    "permissions-policy",
  ];

  for (const name of required) {
    it(`sets ${name}`, () => {
      expect(applied().get(name)).toBeTruthy();
    });
  }

  it("protects against framing twice over", () => {
    // `frame-ancestors` is the control browsers actually enforce now; the
    // older header is there for anything that cannot read a CSP.
    expect(csp().get("frame-ancestors")).toBe("'none'");
    expect(applied().get("x-frame-options")).toBe("DENY");
  });
});

describe("the content security policy", () => {
  it("defaults to this origin and nothing else", () => {
    expect(csp().get("default-src")).toBe("'self'");
  });

  it("allows no external origin anywhere", () => {
    // The deployed page loads nothing off-origin. If that ever changes, the
    // change should be made here deliberately rather than discovered.
    const value = applied().get("content-security-policy")!;
    expect(value).not.toMatch(/https?:\/\//);
    expect(value).not.toContain("*");
  });

  it("pins the two directives that carry 'unsafe-inline'", () => {
    // Both are documented in the module: the framework inlines its hydration
    // and flight-data scripts, and `global-error.tsx` styles inline so it can
    // render when no stylesheet has loaded. The test states the exception so
    // a third one cannot be added quietly.
    const unsafe = [...csp()]
      .filter(([, value]) => value.includes("'unsafe-inline'"))
      .map(([name]) => name)
      .sort();
    expect(unsafe).toEqual(["script-src", "style-src"]);
  });

  it("never allows 'unsafe-eval'", () => {
    expect(applied().get("content-security-policy")).not.toContain("'unsafe-eval'");
  });

  it("closes the routes an injected inline script would use", () => {
    const directives = csp();
    // It can run, because of the exception above. It still cannot call home,
    // retarget a form, or move the document base.
    expect(directives.get("connect-src")).toBe("'self'");
    expect(directives.get("form-action")).toBe("'self'");
    expect(directives.get("base-uri")).toBe("'self'");
    expect(directives.get("object-src")).toBe("'none'");
    expect(directives.get("frame-src")).toBe("'none'");
  });
});

describe("transport", () => {
  it("asks for HTTPS for two years, subdomains included", () => {
    const value = applied().get("strict-transport-security")!;
    expect(value).toContain("includeSubDomains");
    const maxAge = Number(/max-age=(\d+)/.exec(value)![1]);
    expect(maxAge).toBeGreaterThanOrEqual(31_536_000);
  });

  it("does not claim preload, which is not ours to claim", () => {
    // The desk is on a shared workers.dev apex. Preloading it would bind
    // every other Worker there.
    expect(applied().get("strict-transport-security")).not.toContain("preload");
  });
});

describe("what leaks when the operator clicks away", () => {
  it("sends no referrer off-origin", () => {
    expect(applied().get("referrer-policy")).toBe("same-origin");
  });

  it("turns off the device capabilities the desk never uses", () => {
    const value = applied().get("permissions-policy")!;
    for (const feature of ["camera", "microphone", "geolocation", "payment", "usb"]) {
      expect(value).toContain(`${feature}=()`);
    }
  });
});

describe("applying the policy", () => {
  it("keeps the body, the status and the application's own headers", async () => {
    const original = new Response("hello", {
      status: 201,
      statusText: "Created",
      headers: { "Content-Type": "text/plain", "X-Request-Id": "req-1" },
    });
    const result = withSecurityHeaders(original);

    expect(result.status).toBe(201);
    expect(result.statusText).toBe("Created");
    expect(await result.text()).toBe("hello");
    expect(result.headers.get("X-Request-Id")).toBe("req-1");
    expect(result.headers.get("Content-Type")).toBe("text/plain");
  });

  it("does not overwrite a header a route set for itself", () => {
    const result = withSecurityHeaders(
      new Response("", { headers: { "Referrer-Policy": "no-referrer" } }),
    );
    expect(result.headers.get("Referrer-Policy")).toBe("no-referrer");
    // The rest still arrive.
    expect(result.headers.get("X-Content-Type-Options")).toBe("nosniff");
  });

  it("covers error responses, not just the pages that worked", () => {
    // A 500 renders HTML too, and an unprotected error page is as good a
    // place to land an injection as any other.
    expect(applied({ status: 500 }).get("content-security-policy")).toBeTruthy();
    expect(applied({ status: 404 }).get("content-security-policy")).toBeTruthy();
    expect(applied({ status: 429 }).get("x-frame-options")).toBe("DENY");
  });

  it("leaves a 304 alone", () => {
    // A revalidation carries no body and no rewritable header set; building a
    // new Response around one throws.
    const notModified = new Response(null, { status: 304 });
    expect(withSecurityHeaders(notModified)).toBe(notModified);
  });

  it("sets every header it declares", () => {
    const result = applied();
    for (const [name] of SECURITY_HEADERS) {
      expect(result.get(name.toLowerCase())).toBeTruthy();
    }
  });
});
