/**
 * The sign-in providers a student can connect on the Account page. Plain
 * data with no server imports, so Server Actions, pages and browser buttons
 * all share one list and one spelling.
 */
export const OAUTH_PROVIDERS = ["github", "google"] as const;

export type OAuthProvider = (typeof OAUTH_PROVIDERS)[number];

export const PROVIDER_LABELS: Record<OAuthProvider, string> = {
  github: "GitHub",
  google: "Google",
};

/** Narrows a form or query value: anything that isn't a known provider is refused. */
export function parseProvider(value: unknown): OAuthProvider | null {
  return OAUTH_PROVIDERS.find((provider) => provider === value) ?? null;
}
