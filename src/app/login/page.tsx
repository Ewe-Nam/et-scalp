import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { getAuth } from "@/lib/auth";
import { LoginForm } from "@/components/auth/LoginForm";
import { Card, CardBody } from "@/components/ui/Card";
import { PaperBadge } from "@/components/ui/Badge";
import { InlineNote } from "@/components/ui/Misc";

export const metadata: Metadata = {
  title: "Sign in — Sentinel Trade Desk",
};

export const dynamic = "force-dynamic";

/** Applies the stored theme before paint, as the desk's own layout does. */
const THEME_SCRIPT = `(function(){try{var raw=localStorage.getItem('sentinel-trade-desk');var t='dark';if(raw){var p=JSON.parse(raw);if(p&&p.state&&p.state.theme)t=p.state.theme;}document.documentElement.setAttribute('data-theme',t);}catch(e){document.documentElement.setAttribute('data-theme','dark');}})();`;

export default async function LoginPage() {
  // Someone already signed in has no business on this page.
  const session = await getAuth().api.getSession({ headers: await headers() });
  if (session) {
    redirect("/");
  }

  return (
    <div className="flex min-h-screen items-center justify-center px-4 py-10">
      <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />

      <div className="w-full max-w-[22rem]">
        <div className="mb-5 text-center">
          <h1 className="text-[17px] font-semibold tracking-tight text-fg">Sentinel Trade Desk</h1>
          <p className="mt-1 text-[12px] text-muted">Sign in to reach the control desk.</p>
        </div>

        <Card>
          <CardBody className="space-y-4">
            <LoginForm />

            <InlineNote tone="paper">
              <span>
                <PaperBadge compact className="mr-1.5 align-middle" />
                This desk simulates trading activity. No order it places reaches a broker, and it
                holds no broker credentials.
              </span>
            </InlineNote>
          </CardBody>
        </Card>

        <p className="mt-4 text-center text-[11px] leading-relaxed text-subtle">
          Accounts are not self-service. The operator account is created from the command line with{" "}
          <code className="rounded bg-surface-2 px-1 py-0.5 text-[10.5px]">operator:create</code>.
        </p>
      </div>
    </div>
  );
}
