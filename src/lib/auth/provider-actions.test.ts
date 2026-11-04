import { beforeEach, describe, expect, it, vi } from "vitest";

/* GitHub and Google sign-in actions, with Supabase, request headers and Next's redirect faked. */
const mocks = vi.hoisted(() => ({
  signInWithOAuth: vi.fn(),
  linkIdentity: vi.fn(),
  getUserIdentities: vi.fn(),
  unlinkIdentity: vi.fn(),
  getSignedInUser: vi.fn(),
  refresh: vi.fn(),
  headers: new Map<string, string>(),
}));

vi.mock("next/navigation", () => ({
  redirect: (path: string) => {
    throw new Error(`REDIRECT ${path}`);
  },
}));
vi.mock("next/cache", () => ({ refresh: mocks.refresh }));
vi.mock("next/headers", () => ({
  headers: async () => ({ get: (name: string) => mocks.headers.get(name) ?? null }),
  cookies: async () => ({ getAll: () => [], delete: vi.fn() }),
}));
vi.mock("@/lib/auth/admin", () => ({}));
vi.mock("@/lib/auth/config", () => ({ getSupabaseConfig: () => null, getSignupCode: () => null }));
vi.mock("@/lib/auth/server", () => ({
  getSignedInUser: mocks.getSignedInUser,
  getSupabase: async () => ({
    auth: {
      signInWithOAuth: mocks.signInWithOAuth,
      linkIdentity: mocks.linkIdentity,
      getUserIdentities: mocks.getUserIdentities,
      unlinkIdentity: mocks.unlinkIdentity,
    },
  }),
  createSupabaseClient: vi.fn(),
}));

import { connectProvider, disconnectProvider, signInWithProvider } from "@/lib/auth/actions";
import type { OAuthProvider } from "@/lib/auth/oauth";

const PROVIDERS: OAuthProvider[] = ["github", "google"];

function urlFor(provider: OAuthProvider): string {
  return `https://project.supabase.co/auth/v1/authorize?provider=${provider}`;
}

function form(fields: Record<string, string>): FormData {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
}

beforeEach(() => {
  for (const mock of Object.values(mocks)) if (typeof mock === "function") mock.mockReset();
  mocks.headers.clear();
  mocks.headers.set("host", "codebuddy.5ee5.dev");
  mocks.headers.set("x-forwarded-proto", "https");
  mocks.signInWithOAuth.mockImplementation(async ({ provider }: { provider: OAuthProvider }) => ({
    data: { url: urlFor(provider) },
    error: null,
  }));
  mocks.linkIdentity.mockImplementation(async ({ provider }: { provider: OAuthProvider }) => ({
    data: { url: urlFor(provider) },
    error: null,
  }));
  mocks.getSignedInUser.mockResolvedValue({ id: "user-1", email: "ada@example.com" });
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe.each(PROVIDERS)("signInWithProvider (%s)", (provider) => {
  it("sends the visitor to the provider, coming back to this site's callback", async () => {
    await expect(signInWithProvider(form({ provider, next: "/debug" }))).rejects.toThrow(`REDIRECT ${urlFor(provider)}`);
    expect(mocks.signInWithOAuth).toHaveBeenCalledWith({
      provider,
      options: { redirectTo: `https://codebuddy.5ee5.dev/auth/callback?next=%2Fdebug&provider=${provider}` },
    });
  });

  it("uses http for the local dev server", async () => {
    mocks.headers.set("host", "192.168.8.8:3001");
    mocks.headers.delete("x-forwarded-proto");
    await expect(signInWithProvider(form({ provider }))).rejects.toThrow("REDIRECT");
    expect(mocks.signInWithOAuth.mock.calls[0][0].options.redirectTo).toBe(
      `http://192.168.8.8:3001/auth/callback?next=%2F&provider=${provider}`,
    );
  });

  it("drops an unsafe next page", async () => {
    await expect(signInWithProvider(form({ provider, next: "https://evil.example" }))).rejects.toThrow("REDIRECT");
    expect(mocks.signInWithOAuth.mock.calls[0][0].options.redirectTo).toMatch(/next=%2F&provider=/);
  });

  it("returns to the login page when Supabase refuses", async () => {
    mocks.signInWithOAuth.mockResolvedValue({ data: { url: null }, error: { code: "validation_failed", status: 400 } });
    await expect(signInWithProvider(form({ provider }))).rejects.toThrow(`REDIRECT /login?error=${provider}_failed`);
  });
});

describe("a provider that isn't on the list", () => {
  it.each([
    ["an unknown name", "facebook"],
    ["a missing field", ""],
    ["a path-like value", "../github"],
  ])("is refused for %s without calling Supabase", async (_label, provider) => {
    const data = provider ? form({ provider }) : form({});
    await expect(signInWithProvider(data)).rejects.toThrow("REDIRECT /login?error=failed");
    await expect(connectProvider(data)).rejects.toThrow("REDIRECT /login?error=failed");
    await expect(disconnectProvider(data)).rejects.toThrow("REDIRECT /login?error=failed");
    expect(mocks.signInWithOAuth).not.toHaveBeenCalled();
    expect(mocks.linkIdentity).not.toHaveBeenCalled();
    expect(mocks.unlinkIdentity).not.toHaveBeenCalled();
  });
});

describe.each(PROVIDERS)("connectProvider (%s)", (provider) => {
  it("links the provider to the signed-in account and comes back to Account", async () => {
    await expect(connectProvider(form({ provider }))).rejects.toThrow(`REDIRECT ${urlFor(provider)}`);
    expect(mocks.linkIdentity).toHaveBeenCalledWith({
      provider,
      options: {
        redirectTo: `https://codebuddy.5ee5.dev/auth/callback?next=%2Faccount%3F${provider}%3Dconnected&provider=${provider}`,
      },
    });
  });

  it("sends a signed-out visitor to sign in", async () => {
    mocks.getSignedInUser.mockResolvedValue(null);
    await expect(connectProvider(form({ provider }))).rejects.toThrow("REDIRECT /login?next=%2Faccount");
    expect(mocks.linkIdentity).not.toHaveBeenCalled();
  });

  it("reports when manual linking is switched off in Supabase", async () => {
    mocks.linkIdentity.mockResolvedValue({ data: { url: null }, error: { code: "manual_linking_disabled", status: 404 } });
    await expect(connectProvider(form({ provider }))).rejects.toThrow(`REDIRECT /account?${provider}=failed`);
  });
});

describe.each(PROVIDERS)("disconnectProvider (%s)", (provider) => {
  const email = { provider: "email", identity_id: "e" };
  const other = { provider: provider === "github" ? "google" : "github", identity_id: "o" };
  const identity = { provider, identity_id: "p" };

  it("unlinks only this provider's identity", async () => {
    mocks.getUserIdentities.mockResolvedValue({ data: { identities: [email, other, identity] } });
    mocks.unlinkIdentity.mockResolvedValue({ error: null });
    await disconnectProvider(form({ provider }));
    expect(mocks.unlinkIdentity).toHaveBeenCalledTimes(1);
    expect(mocks.unlinkIdentity).toHaveBeenCalledWith(identity);
    expect(mocks.refresh).toHaveBeenCalled();
  });

  it("reports a failed disconnect", async () => {
    mocks.getUserIdentities.mockResolvedValue({ data: { identities: [email, identity] } });
    mocks.unlinkIdentity.mockResolvedValue({ error: { code: "single_identity_not_deletable", status: 422 } });
    await expect(disconnectProvider(form({ provider }))).rejects.toThrow(`REDIRECT /account?${provider}=disconnect_failed`);
  });

  it("does nothing when it isn't connected", async () => {
    mocks.getUserIdentities.mockResolvedValue({ data: { identities: [email, other] } });
    await disconnectProvider(form({ provider }));
    expect(mocks.unlinkIdentity).not.toHaveBeenCalled();
  });
});
