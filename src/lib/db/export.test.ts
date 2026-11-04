import { beforeEach, describe, expect, it, vi, type Mock } from "vitest";
import type { CodeBuddyClient } from "@/lib/auth/server";
import { exportAccountData } from "@/lib/db/export";

/*
 * The student's data export, with Supabase faked. Each table answers the
 * way the real query builder does: `.select().order()...range()` for
 * history, `.select().order()` for Practice progress.
 */

const USER = { id: "00000000-0000-4000-8000-000000000001", email: "ada@example.com" };
const NOW = new Date("2026-11-05T09:30:00Z");

type AnyMock = Mock<(...args: unknown[]) => unknown>;

interface Fake {
  getUser: AnyMock;
  getUserIdentities: AnyMock;
  historyPages: AnyMock;
  progress: AnyMock;
}

function historyRow(n: number, overrides: Record<string, unknown> = {}) {
  return {
    id: `id-${n}`,
    mode: "learn",
    created_at: `2026-11-04T10:${String(n % 60).padStart(2, "0")}:00Z`,
    answered_at: `2026-11-04T10:${String(n % 60).padStart(2, "0")}:05Z`,
    model: "claude-test",
    request: { mode: "learn", question: `Question ${n}` },
    response: { explanation: `Answer ${n}` },
    ...overrides,
  };
}

function build(fake: Fake): CodeBuddyClient {
  return {
    auth: { getUser: fake.getUser, getUserIdentities: fake.getUserIdentities },
    from: (table: string) => {
      if (table === "ai_requests") {
        const chain = {
          select: () => chain,
          order: () => chain,
          range: (from: number, to: number) => fake.historyPages(from, to),
        };
        return chain;
      }
      return { select: () => ({ order: () => fake.progress() }) };
    },
  } as unknown as CodeBuddyClient;
}

let fake: Fake;

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  fake = {
    getUser: vi.fn().mockResolvedValue({
      data: { user: { id: USER.id, email: "ada@example.com", created_at: "2026-10-30T08:00:00Z" } },
      error: null,
    }),
    getUserIdentities: vi.fn().mockResolvedValue({
      data: {
        identities: [
          { provider: "email", created_at: "2026-10-30T08:00:00Z", identity_data: { email: "ada@example.com", sub: "x" } },
          {
            provider: "google",
            created_at: "2026-11-04T19:00:00Z",
            identity_data: {
              email: "ada@gmail.com",
              name: "Ada L",
              picture: "https://example.com/a.png",
              sub: "1234567890",
              iss: "https://accounts.google.com",
              email_verified: true,
            },
          },
        ],
      },
      error: null,
    }),
    historyPages: vi.fn().mockResolvedValue({ data: [historyRow(1)], error: null }),
    progress: vi.fn().mockResolvedValue({
      data: [
        {
          exercise_id: "fizzbuzz",
          draft: "print(1)",
          hints_used: 2,
          last_verdict: "partial",
          solved_at: null,
          updated_at: "2026-11-03T12:00:00Z",
        },
      ],
      error: null,
    }),
  };
});

describe("exportAccountData", () => {
  it("collects the account, sign-in methods, history and Practice progress", async () => {
    const data = await exportAccountData(build(fake), USER, NOW);
    expect(data).toMatchObject({
      exportedAt: "2026-11-05T09:30:00.000Z",
      account: { id: USER.id, email: "ada@example.com", createdAt: "2026-10-30T08:00:00Z" },
      history: [
        {
          id: "id-1",
          mode: "learn",
          askedAt: "2026-11-04T10:01:00Z",
          answeredAt: "2026-11-04T10:01:05Z",
          model: "claude-test",
          request: { mode: "learn", question: "Question 1" },
          response: { explanation: "Answer 1" },
        },
      ],
      practiceProgress: [
        {
          exerciseId: "fizzbuzz",
          draft: "print(1)",
          hintsUsed: 2,
          lastVerdict: "partial",
          solvedAt: null,
          updatedAt: "2026-11-03T12:00:00Z",
        },
      ],
    });
    expect(data?.about).toMatch(/password is not included/);
  });

  it("copies only the profile fields a provider sent, not internal ids or flags", async () => {
    const data = await exportAccountData(build(fake), USER, NOW);
    const google = data?.account.signInMethods.find((m) => m.provider === "google");
    expect(google).toEqual({
      provider: "google",
      connectedAt: "2026-11-04T19:00:00Z",
      details: { email: "ada@gmail.com", name: "Ada L", picture: "https://example.com/a.png" },
    });
    expect(JSON.stringify(data)).not.toMatch(/1234567890|accounts\.google\.com|email_verified/);
  });

  it("keeps deleted history entries as a time only", async () => {
    fake.historyPages.mockResolvedValue({
      data: [historyRow(2, { request: null, response: null, model: null, answered_at: null })],
      error: null,
    });
    const data = await exportAccountData(build(fake), USER, NOW);
    expect(data?.history).toEqual([
      { id: "id-2", mode: "learn", askedAt: "2026-11-04T10:02:00Z", answeredAt: null, model: null, request: null, response: null },
    ]);
  });

  it("is well formed for a brand-new account with nothing saved", async () => {
    fake.historyPages.mockResolvedValue({ data: [], error: null });
    fake.progress.mockResolvedValue({ data: [], error: null });
    const data = await exportAccountData(build(fake), USER, NOW);
    expect(data?.history).toEqual([]);
    expect(data?.practiceProgress).toEqual([]);
  });

  it("reads history page by page until a short page", async () => {
    const full = Array.from({ length: 500 }, (_, i) => historyRow(i));
    fake.historyPages
      .mockResolvedValueOnce({ data: full, error: null })
      .mockResolvedValueOnce({ data: [historyRow(900)], error: null });
    const data = await exportAccountData(build(fake), USER, NOW);
    expect(data?.history).toHaveLength(501);
    expect(fake.historyPages).toHaveBeenNthCalledWith(1, 0, 499);
    expect(fake.historyPages).toHaveBeenNthCalledWith(2, 500, 999);
  });

  it("gives up rather than loop forever on an endless history", async () => {
    fake.historyPages.mockResolvedValue({ data: Array.from({ length: 500 }, (_, i) => historyRow(i)), error: null });
    expect(await exportAccountData(build(fake), USER, NOW)).toBeNull();
    expect(fake.historyPages).toHaveBeenCalledTimes(20);
  });

  it.each([
    ["the account can't be read", () => fake.getUser.mockResolvedValue({ data: { user: null }, error: { code: "x" } })],
    ["the sign-in methods can't be read", () => fake.getUserIdentities.mockResolvedValue({ data: null, error: { code: "x" } })],
    ["the history can't be read", () => fake.historyPages.mockResolvedValue({ data: null, error: { code: "42501" } })],
    ["Practice progress can't be read", () => fake.progress.mockResolvedValue({ data: null, error: { code: "42501" } })],
  ])("returns nothing, not a partial copy, when %s", async (_label, breakIt) => {
    breakIt();
    expect(await exportAccountData(build(fake), USER, NOW)).toBeNull();
  });

  it("logs only a step and an error code, never the student's data", async () => {
    fake.historyPages.mockResolvedValue({ data: null, error: { code: "42501" } });
    await exportAccountData(build(fake), USER, NOW);
    const logged = JSON.stringify((console.error as unknown as { mock: { calls: unknown[] } }).mock.calls);
    expect(logged).toContain("42501");
    expect(logged).not.toMatch(/ada@|Question|Answer/);
  });
});
