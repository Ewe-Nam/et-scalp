"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getAuth } from "@/lib/auth";

/**
 * Ends the session on the server, not just in the browser.
 *
 * Better Auth deletes the session row and clears the cookie, so the token
 * cannot be replayed afterwards even if someone captured it.
 */
export async function signOutAction() {
  await getAuth().api.signOut({ headers: await headers() });
  redirect("/login");
}
