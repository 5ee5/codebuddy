import { beforeEach, describe, expect, it, vi } from "vitest";

const { getRequestContext, exportAccountData } = vi.hoisted(() => ({
  getRequestContext: vi.fn(),
  exportAccountData: vi.fn(),
}));
vi.mock("@/lib/auth/server", () => ({ getRequestContext }));
vi.mock("@/lib/db/export", () => ({ exportAccountData }));

import { GET } from "@/app/account/export/route";

const USER = { id: "00000000-0000-4000-8000-000000000001", email: "ada@example.com" };
const SUPABASE = {};
const DATA = {
  exportedAt: "2026-11-05T09:30:00.000Z",
  about: "A copy",
  account: { id: USER.id, email: USER.email, createdAt: null, signInMethods: [] },
  history: [],
  practiceProgress: [],
};

function get(headers: Record<string, string> = {}): Promise<Response> {
  return GET(new Request("https://codebuddy.example/account/export", { headers }));
}

beforeEach(() => {
  getRequestContext.mockReset().mockResolvedValue({ user: USER, supabase: SUPABASE });
  exportAccountData.mockReset().mockResolvedValue(DATA);
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("GET /account/export", () => {
  it("sends the student's data as a downloadable JSON file", async () => {
    const res = await get();
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/json; charset=utf-8");
    expect(res.headers.get("content-disposition")).toBe('attachment; filename="codebuddy-data-2026-11-05.json"');
    expect(await res.json()).toEqual(DATA);
  });

  it("reads through the signed-in student's own client", async () => {
    await get();
    expect(exportAccountData).toHaveBeenCalledWith(SUPABASE, USER);
  });

  it("is never cached or sniffed", async () => {
    const res = await get();
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
  });

  it("returns 401 when nobody is signed in, without reading any data", async () => {
    getRequestContext.mockResolvedValue(null);
    const res = await get();
    expect(res.status).toBe(401);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.headers.get("content-disposition")).toBeNull();
    expect(exportAccountData).not.toHaveBeenCalled();
  });

  it("returns 503 with no file when the data can't be read", async () => {
    exportAccountData.mockResolvedValue(null);
    const res = await get();
    expect(res.status).toBe(503);
    expect(res.headers.get("content-disposition")).toBeNull();
  });
});
