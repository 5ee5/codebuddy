"use client";

import { useSearchParams } from "next/navigation";
import { useFormStatus } from "react-dom";
import { Icon } from "@/components/icons";
import { buttonSecondary } from "@/components/ui/styles";
import { signInWithProvider } from "@/lib/auth/actions";
import { PROVIDER_LABELS, type OAuthProvider } from "@/lib/auth/oauth";

function Submit({ provider }: { provider: OAuthProvider }) {
  const { pending } = useFormStatus();
  const label = PROVIDER_LABELS[provider];
  return (
    <button type="submit" disabled={pending} className={`${buttonSecondary} w-full`}>
      <Icon name={pending ? "spinner" : provider} className={`size-4 ${pending ? "animate-spin" : ""}`} />
      {pending ? `Opening ${label}…` : `Sign in with ${label}`}
    </button>
  );
}

/** For students who connected this provider on their Account page. Keeps `?next=` like the email form. */
export function ProviderSignInButton({ provider }: { provider: OAuthProvider }) {
  const next = useSearchParams().get("next") ?? "/";
  return (
    <form action={signInWithProvider}>
      <input type="hidden" name="next" value={next} />
      <input type="hidden" name="provider" value={provider} />
      <Submit provider={provider} />
    </form>
  );
}
