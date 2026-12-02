"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { APIError } from "better-auth/api";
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

export async function signInAction(_previous: LoginState, formData: FormData): Promise<LoginState> {
  const email = String(formData.get("email") ?? "").trim();
  const password = String(formData.get("password") ?? "");

  if (!email || !password) {
    return { error: "Enter your email address and password.", email };
  }

  try {
    await getAuth().api.signInEmail({
      body: { email, password },
      headers: await headers(),
    });
  } catch (error) {
    // Rate limiting is worth naming: it is not a wrong password, and leaving
    // the operator guessing would be worse than saying they must wait.
    if (error instanceof APIError && error.status === "TOO_MANY_REQUESTS") {
      return { error: "Too many sign-in attempts. Wait a few minutes and try again.", email };
    }
    if (error instanceof APIError) {
      return { error: GENERIC_FAILURE, email };
    }
    // A genuine fault — an unreachable database, a missing secret — is not a
    // credential problem, and pretending otherwise would send the operator
    // hunting for a typo that is not there.
    console.error("Sign-in failed with a non-credential error:", error);
    return { error: "Sign-in is unavailable right now. Check the Worker logs.", email };
  }

  // Outside the try/catch on purpose: redirect() signals by throwing, and
  // catching it here would turn a successful sign-in into an error message.
  redirect("/");
}
