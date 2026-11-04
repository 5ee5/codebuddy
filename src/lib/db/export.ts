import "server-only";
import type { CodeBuddyClient, SignedInUser } from "@/lib/auth/server";
import type { Json } from "@/lib/db/types";

/*
 * "Download your data": a copy of everything CodeBuddy stores about one
 * student. It reads through the student's own Supabase client, so row-level
 * security means it can only ever contain their own rows. The password is
 * never in it: it exists only in scrambled form, out of reach of this code.
 */

export interface ExportedSignInMethod {
  provider: string;
  connectedAt: string | null;
  /** Name, email and picture link the provider gave CodeBuddy. */
  details: Record<string, string>;
}

export interface ExportedHistoryEntry {
  id: string;
  mode: "learn" | "debug";
  askedAt: string;
  answeredAt: string | null;
  model: string | null;
  /** `null` for entries the student deleted: only the time they asked is kept. */
  request: Json | null;
  response: Json | null;
}

export interface ExportedProgress {
  exerciseId: string;
  draft: string;
  hintsUsed: number;
  lastVerdict: string | null;
  solvedAt: string | null;
  updatedAt: string;
}

export interface AccountExport {
  exportedAt: string;
  about: string;
  account: {
    id: string;
    email: string | null;
    createdAt: string | null;
    signInMethods: ExportedSignInMethod[];
  };
  history: ExportedHistoryEntry[];
  practiceProgress: ExportedProgress[];
}

const ABOUT =
  "A copy of the data CodeBuddy stores about you. Your password is not included: it is kept only in scrambled form. " +
  "History entries you deleted show only when you asked, with no question or answer. History is removed after 90 days.";

/** The only provider fields copied out; anything else a provider sends is left behind. */
const PROFILE_FIELDS = ["email", "name", "full_name", "user_name", "preferred_username", "avatar_url", "picture"];

const PAGE_SIZE = 500;
const MAX_PAGES = 20;

function logFailure(step: string, code: string | undefined): void {
  console.error("[export]", step, code ?? "-");
}

function profileDetails(data: Record<string, unknown> | undefined): Record<string, string> {
  const details: Record<string, string> = {};
  for (const field of PROFILE_FIELDS) {
    const value = data?.[field];
    if (typeof value === "string" && value) details[field] = value;
  }
  return details;
}

/** Everything stored for this student, or `null` if any part couldn't be read (never a partial copy). */
export async function exportAccountData(
  supabase: CodeBuddyClient,
  user: SignedInUser,
  now: Date = new Date(),
): Promise<AccountExport | null> {
  const [{ data: authUser, error: userError }, { data: identities, error: identitiesError }] = await Promise.all([
    supabase.auth.getUser(),
    supabase.auth.getUserIdentities(),
  ]);
  if (userError || !authUser?.user || identitiesError) {
    logFailure("account", userError?.code ?? identitiesError?.code);
    return null;
  }

  const history: ExportedHistoryEntry[] = [];
  for (let page = 0; ; page++) {
    if (page >= MAX_PAGES) {
      logFailure("history", "too_many_rows");
      return null;
    }
    const { data, error } = await supabase
      .from("ai_requests")
      .select("id, mode, created_at, answered_at, model, request, response")
      .order("created_at", { ascending: false })
      .order("id")
      .range(page * PAGE_SIZE, (page + 1) * PAGE_SIZE - 1);
    if (error || !data) {
      logFailure("history", error?.code);
      return null;
    }
    for (const row of data) {
      history.push({
        id: row.id,
        mode: row.mode,
        askedAt: row.created_at,
        answeredAt: row.answered_at,
        model: row.model,
        request: row.request,
        response: row.response,
      });
    }
    if (data.length < PAGE_SIZE) break;
  }

  const { data: progress, error: progressError } = await supabase
    .from("practice_progress")
    .select("exercise_id, draft, hints_used, last_verdict, solved_at, updated_at")
    .order("exercise_id");
  if (progressError || !progress) {
    logFailure("practice", progressError?.code);
    return null;
  }

  return {
    exportedAt: now.toISOString(),
    about: ABOUT,
    account: {
      id: user.id,
      email: authUser.user.email ?? user.email,
      createdAt: authUser.user.created_at ?? null,
      signInMethods: identities.identities.map((identity) => ({
        provider: identity.provider,
        connectedAt: identity.created_at ?? null,
        details: profileDetails(identity.identity_data),
      })),
    },
    history,
    practiceProgress: progress.map((row) => ({
      exerciseId: row.exercise_id,
      draft: row.draft,
      hintsUsed: row.hints_used,
      lastVerdict: row.last_verdict,
      solvedAt: row.solved_at,
      updatedAt: row.updated_at,
    })),
  };
}
