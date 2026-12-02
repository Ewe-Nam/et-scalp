import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { getAuth } from "@/lib/auth";
import { AppShell } from "@/components/shell/AppShell";

/**
 * Every route in this group is rendered on the server for each request, and
 * none of them renders until the session has been validated here.
 *
 * This is the access control for the desk. The sign-out control in the top bar
 * and anything else in the interface is presentation — hiding a button has
 * never stopped anyone from requesting a URL.
 */
export const dynamic = "force-dynamic";

export default async function DeskLayout({ children }: { children: React.ReactNode }) {
  // Validates the session token against the database rather than trusting the
  // cookie's contents, so a forged or expired cookie gets nothing.
  const session = await getAuth().api.getSession({ headers: await headers() });

  if (!session) {
    redirect("/login");
  }

  return <AppShell operatorEmail={session.user.email}>{children}</AppShell>;
}
