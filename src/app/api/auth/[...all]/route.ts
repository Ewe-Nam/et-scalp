import { toNextJsHandler } from "better-auth/next-js";
import { getAuth } from "@/lib/auth";

/**
 * Better Auth's own endpoints: sign-in, sign-out, session lookup.
 *
 * Sign-up is reachable here too, but `disableSignUp` in the auth options makes
 * it reject every request — this desk has one operator, seeded deliberately.
 *
 * The handler is resolved per request rather than at module load so a missing
 * secret returns an error from this route instead of breaking the whole Worker.
 */
export async function GET(request: Request) {
  return toNextJsHandler(getAuth()).GET(request);
}

export async function POST(request: Request) {
  return toNextJsHandler(getAuth()).POST(request);
}
