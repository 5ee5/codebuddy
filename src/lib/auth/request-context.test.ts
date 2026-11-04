import { beforeEach, describe, expect, it, vi } from "vitest";

/*
 * getRequestContext decides who made a paid API request: a native client's
 * bearer token, or the browser's session cookie. Both Supabase client
 * builders are faked, so these tests only check which one is used and how.
 */
const mocks = vi.hoisted(() => ({
  createServerClient: vi.fn(),
  createClient: vi.fn(),
  getClaims: vi.fn(),
}));

vi.mock("@supabase/ssr", () => ({ createServerClient: mocks.createServerClient }));
vi.mock("@supabase/supabase-js", () => ({ createClient: mocks.createClient }));
vi.mock("next/headers", () => ({ cookies: async () => ({ getAll: () => [], set: vi.fn() }) }));
vi.mock("next/server", () => ({ connection: async () => {} }));

import { getRequestContext } from "@/lib/auth/server";

const URL_ = "https://project.supabase.co";
const KEY = "sb_publishable_test";
const SUB = "00000000-0000-4000-8000-000000000001";

const cookieClient = { auth: { getClaims: mocks.getClaims }, kind: "cookie" };
const bearerClient = { auth: { getClaims: mocks.getClaims }, kind: "bearer" };

function request(authorization?: string): Request {
  return new Request("https://codebuddy.example/api/learn", {
    method: "POST",
    headers: authorization === undefined ? {} : { authorization },
  });
}

beforeEach(() => {
  vi.stubEnv("SUPABASE_URL", URL_);
  vi.stubEnv("SUPABASE_PUBLISHABLE_KEY", KEY);
  for (const mock of Object.values(mocks)) mock.mockReset();
  mocks.createServerClient.mockReturnValue(cookieClient);
  mocks.createClient.mockReturnValue(bearerClient);
  mocks.getClaims.mockResolvedValue({ data: { claims: { sub: SUB, email: "ada@example.com" } }, error: null });
});

describe("getRequestContext: no bearer token", () => {
  it("uses the session cookie and verifies the session the client already holds", async () => {
    const context = await getRequestContext(request());
    expect(context).toEqual({ user: { id: SUB, email: "ada@example.com" }, supabase: cookieClient });
    expect(mocks.createServerClient).toHaveBeenCalledTimes(1);
    expect(mocks.createClient).not.toHaveBeenCalled();
    expect(mocks.getClaims).toHaveBeenCalledWith(undefined);
  });

  it("returns null when nobody is signed in", async () => {
    mocks.getClaims.mockResolvedValue({ data: null, error: { message: "no session" } });
    expect(await getRequestContext(request())).toBeNull();
  });

  it.each([
    ["a different scheme", "Basic dXNlcjpwYXNz"],
    ["a bare scheme", "Bearer"],
    ["an empty token", "Bearer    "],
  ])("treats %s as no token and uses the cookie", async (_label, header) => {
    await getRequestContext(request(header));
    expect(mocks.createServerClient).toHaveBeenCalledTimes(1);
    expect(mocks.createClient).not.toHaveBeenCalled();
    expect(mocks.getClaims).toHaveBeenCalledWith(undefined);
  });
});

describe("getRequestContext: bearer token", () => {
  it("builds a stateless client that sends the token, and verifies that token", async () => {
    const context = await getRequestContext(request("Bearer abc.def.ghi"));
    expect(context).toEqual({ user: { id: SUB, email: "ada@example.com" }, supabase: bearerClient });
    expect(mocks.createClient).toHaveBeenCalledWith(URL_, KEY, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      global: { headers: { Authorization: "Bearer abc.def.ghi" } },
    });
    expect(mocks.getClaims).toHaveBeenCalledWith("abc.def.ghi");
  });

  it("never reads the cookie when a token is sent", async () => {
    await getRequestContext(request("Bearer abc.def.ghi"));
    expect(mocks.createServerClient).not.toHaveBeenCalled();
  });

  it("trims spaces around the token", async () => {
    await getRequestContext(request("Bearer   abc.def.ghi  "));
    expect(mocks.getClaims).toHaveBeenCalledWith("abc.def.ghi");
  });

  it("returns null for a bad token and does not fall back to the cookie", async () => {
    mocks.getClaims.mockResolvedValue({ data: null, error: { message: "invalid JWT" } });
    expect(await getRequestContext(request("Bearer not-a-real-token"))).toBeNull();
    expect(mocks.createServerClient).not.toHaveBeenCalled();
  });

  it("returns null when the token names no user", async () => {
    mocks.getClaims.mockResolvedValue({ data: { claims: { role: "anon" } }, error: null });
    expect(await getRequestContext(request("Bearer anon-key-jwt"))).toBeNull();
  });

  it("gives a null email when the token has none", async () => {
    mocks.getClaims.mockResolvedValue({ data: { claims: { sub: SUB } }, error: null });
    const context = await getRequestContext(request("Bearer abc.def.ghi"));
    expect(context?.user).toEqual({ id: SUB, email: null });
  });
});

describe("getRequestContext: not set up", () => {
  it("returns null without building any client when Supabase isn't configured", async () => {
    vi.stubEnv("SUPABASE_URL", "");
    vi.stubEnv("SUPABASE_PUBLISHABLE_KEY", "");
    expect(await getRequestContext(request("Bearer abc.def.ghi"))).toBeNull();
    expect(mocks.createClient).not.toHaveBeenCalled();
    expect(mocks.createServerClient).not.toHaveBeenCalled();
  });
});
