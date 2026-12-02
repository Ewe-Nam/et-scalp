"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { parseSetCookieHeader, toCookieOptions } from "better-auth/cookies";
import { getAuth } from "@/lib/auth";

export interface LoginState {
  error: string | null;
  /** Echoed back so a failed attempt does not clear the field. */
  email: string;
}

/**
 * Deliberately the same message whether the address is unknown or the password
 * is wrong. Saying "no such account" would let anyone probe which addresses
 * exist on this desk.
 */
const GENERIC_FAILURE = "Invalid email or password.";
const RATE_LIMITED = "Too many sign-in attempts. Wait a few minutes and try again.";

/**
 * Hands the sign-in to Better Auth's own HTTP handler rather than calling
 * `auth.api.signInEmail()` directly.
 *
 * This is the whole point of the indirection: the rate limiter runs in the
 * router's `onRequest`, so it only sees requests that go through the handler.
 * `auth.api.*` invokes the endpoint function underneath the router and skips
 * it — which would leave this form, the one surface an attacker can actually
 * reach, with no brute-force protection at all. The origin and Fetch-Metadata
 * CSRF checks live in the same place.
 *
 * Cookies set by the handler are copied onto the Next.js response by hand,
 * because the Response object this returns is not the one sent to the browser.
 */
async function signInThroughHandler(email: string, password: string): Promise<Response> {
  const incoming = await headers();
  const auth = getAuth();

  // The handler routes on the pathname, so the origin only has to be the one
  // the request actually arrived at for the CSRF check to agree with itself.
  const origin = incoming.get("origin") ?? `https://${incoming.get("host") ?? "localhost"}`;

  const forwarded = new Headers({
    "content-type": "application/json",
    origin,
  });
  // Carried through so the limiter keys on the real client, not one bucket for
  // everyone, and so an existing session cookie is still visible to the router.
  //
  // `cf-connecting-ip` only — Cloudflare's edge overwrites it on every inbound
  // request, so a client cannot forge it. `x-forwarded-for` is deliberately not
  // forwarded: it is attacker-controlled, and while `ipAddressHeaders` in
  // src/lib/auth/options.ts currently pins resolution to `cf-connecting-ip`,
  // relaxing that line later would silently turn a forwarded x-forwarded-for
  // into a rate-limit bypass. Nothing downstream reads it.
  for (const name of ["cookie", "cf-connecting-ip", "user-agent"]) {
    const value = incoming.get(name);
    if (value) forwarded.set(name, value);
  }

  return auth.handler(
    new Request(`${origin}/api/auth/sign-in/email`, {
      method: "POST",
      headers: forwarded,
      body: JSON.stringify({ email, password }),
    }),
  );
}

/** Copies the handler's Set-Cookie headers onto the response Next.js will send. */
async function applyCookies(response: Response) {
  const setCookie = response.headers.get("set-cookie");
  if (!setCookie) return;

  const store = await cookies();
  for (const [name, attributes] of parseSetCookieHeader(setCookie)) {
    store.set(name, decodeURIComponent(attributes.value), toCookieOptions(attributes));
  }
}

export async function signInAction(_previous: LoginState, formData: FormData): Promise<LoginState> {
  const email = String(formData.get("email") ?? "").trim();
  const password = String(formData.get("password") ?? "");

  if (!email || !password) {
    return { error: "Enter your email address and password.", email };
  }

  let response: Response;
  try {
    response = await signInThroughHandler(email, password);
  } catch (error) {
    // A genuine fault — an unreachable database, a missing secret — is not a
    // credential problem, and pretending otherwise would send the operator
    // hunting for a typo that is not there.
    console.error("Sign-in failed before it reached the auth handler:", error);
    return { error: "Sign-in is unavailable right now. Check the Worker logs.", email };
  }

  if (response.status === 429) {
    // Worth naming: it is not a wrong password, and leaving the operator
    // guessing would be worse than telling them to wait.
    return { error: RATE_LIMITED, email };
  }

  if (!response.ok) {
    return { error: GENERIC_FAILURE, email };
  }

  await applyCookies(response);

  // Outside any try/catch on purpose: redirect() signals by throwing, and
  // catching it here would turn a successful sign-in into an error message.
  redirect("/");
}
