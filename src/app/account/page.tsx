import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { DeleteAccountForm } from "@/components/auth/delete-account-form";
import { FormMessage } from "@/components/auth/form-parts";
import { PasswordForm } from "@/components/auth/password-form";
import { Icon } from "@/components/icons";
import { buttonSecondary, eyebrow, panel } from "@/components/ui/styles";
import { connectProvider, disconnectProvider, signOut } from "@/lib/auth/actions";
import { PROVIDER_LABELS, type OAuthProvider } from "@/lib/auth/oauth";
import { loginPathFor } from "@/lib/auth/paths";
import { enabledProviders } from "@/lib/auth/providers";
import { getSignedInUser, getSupabase } from "@/lib/auth/server";

export const metadata: Metadata = {
  title: "Account",
};

/** The signed-in email. The proxy already redirects signed-out visitors; this is the real check. */
async function SignedInAs() {
  const user = await getSignedInUser();
  if (!user) redirect(loginPathFor("/account"));
  return (
    <p className="mt-3 text-base leading-relaxed text-muted">
      Signed in as <strong className="font-semibold break-all text-ink">{user.email ?? "unknown email"}</strong>
    </p>
  );
}

/** Results of connecting a provider, from `?github=` or `?google=` (set by /auth/callback and the actions). */
function messageFor(label: string, status: string): { message: string; ok?: boolean } | undefined {
  switch (status) {
    case "connected":
      return { message: `${label} is connected. Next time you can use “Sign in with ${label}”.`, ok: true };
    case "taken":
      return { message: `That ${label} account is already connected to another CodeBuddy account.` };
    case "failed":
      return { message: `Connecting ${label} didn’t work. Try again in a little while.` };
    case "disconnect_failed":
      return { message: `${label} couldn’t be disconnected right now. Try again in a little while.` };
  }
}

/** Who the provider says the student is: GitHub gives a username, Google an email address. */
function connectedAs(provider: OAuthProvider, data: Record<string, unknown> | undefined): string | null {
  if (provider === "github") return typeof data?.user_name === "string" ? `@${data.user_name}` : null;
  return typeof data?.email === "string" ? data.email : null;
}

/** Connect or disconnect one provider. Shown only once it is switched on in Supabase. */
function ProviderConnection({
  provider,
  identity,
  status,
}: {
  provider: OAuthProvider;
  identity: { identity_data?: Record<string, unknown> } | undefined;
  status: string | string[] | undefined;
}) {
  const label = PROVIDER_LABELS[provider];
  const who = connectedAs(provider, identity?.identity_data);
  const result = typeof status === "string" ? messageFor(label, status) : undefined;

  return (
    <section aria-labelledby={`${provider}-title`} className={`${panel} flex flex-col gap-4 p-5`}>
      <div>
        <h2 id={`${provider}-title`} className="flex items-center gap-2 text-lg font-semibold">
          <Icon name={provider} className="size-5" />
          {label}
        </h2>
        <p className="mt-1 text-sm leading-relaxed text-muted">
          {identity
            ? `Connected${who ? ` as ${who}` : ""}. You can sign in with ${label} or with your password.`
            : `Connect your ${label} account to sign in with one click. Your password keeps working too.`}
        </p>
      </div>
      <FormMessage message={result?.message} ok={result?.ok} />
      <form action={identity ? disconnectProvider : connectProvider}>
        <input type="hidden" name="provider" value={provider} />
        <button type="submit" className={buttonSecondary}>
          <Icon name={provider} className="size-4" />
          {identity ? `Disconnect ${label}` : `Connect ${label}`}
        </button>
      </form>
    </section>
  );
}

async function ProviderConnections({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [providers, supabase, query] = await Promise.all([enabledProviders(), getSupabase(), searchParams]);
  if (providers.length === 0 || !supabase) return null;
  const { data } = await supabase.auth.getUserIdentities();
  return providers.map((provider) => (
    <ProviderConnection
      key={provider}
      provider={provider}
      identity={data?.identities.find((i) => i.provider === provider)}
      status={query[provider]}
    />
  ));
}

export default function AccountPage({ searchParams }: PageProps<"/account">) {
  return (
    <div className="mx-auto flex max-w-md flex-col gap-6 py-4 md:py-12">
      <div>
        <p className={eyebrow}>Account</p>
        <h1 className="font-display mt-3 text-4xl font-semibold sm:text-5xl">Your account</h1>
        <Suspense fallback={<p className="mt-3 h-7" aria-hidden="true" />}>
          <SignedInAs />
        </Suspense>
      </div>
      <Link
        href="/history"
        className={`${panel} flex min-h-11 items-center gap-3 p-5 font-semibold transition-colors duration-150 hover:bg-surface-2`}
      >
        <Icon name="file" className="size-5 shrink-0" />
        <span className="grow">
          History
          <span className="block text-sm font-normal text-muted">Your saved Learn and Debug answers</span>
        </span>
        <Icon name="arrowRight" className="size-4 text-muted" />
      </Link>
      <Suspense fallback={null}>
        <ProviderConnections searchParams={searchParams} />
      </Suspense>
      <PasswordForm />
      <section aria-labelledby="export-title" className={`${panel} flex flex-col gap-4 p-5`}>
        <div>
          <h2 id="export-title" className="flex items-center gap-2 text-lg font-semibold">
            <Icon name="download" className="size-5" />
            Download your data
          </h2>
          <p className="mt-1 text-sm leading-relaxed text-muted">
            A file with your account details, your saved Learn and Debug history and your Practice
            progress. Your password isn’t in it.
          </p>
        </div>
        {/* A plain link, not <Link>: it's a file, so it must not be prefetched or handled by the router. */}
        <a href="/account/export" download className={buttonSecondary}>
          <Icon name="download" className="size-4" />
          Download my data
        </a>
      </section>
      <form action={signOut}>
        <button type="submit" className={buttonSecondary}>
          <Icon name="signOut" className="size-4" />
          Sign out
        </button>
      </form>
      <DeleteAccountForm />
      <p className="text-sm text-muted">
        <Link href="/privacy" className="font-semibold text-ink underline underline-offset-4">
          Privacy
        </Link>
        : what CodeBuddy stores and for how long.
      </p>
    </div>
  );
}
