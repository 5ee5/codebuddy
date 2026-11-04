import { failure } from "@/lib/assistant/errors";
import { getRequestContext } from "@/lib/auth/server";
import { exportAccountData } from "@/lib/db/export";

/*
 * GET /account/export: the signed-in student's data as a JSON file. The
 * proxy sends signed-out visitors to the login page; this checks the user
 * again, because the proxy is only for navigation. The file is never cached.
 */

const NO_STORE = { "Cache-Control": "no-store" };

export async function GET(request: Request): Promise<Response> {
  const context = await getRequestContext(request);
  if (!context) return Response.json(failure("access_denied"), { status: 401, headers: NO_STORE });

  const data = await exportAccountData(context.supabase, context.user);
  if (!data) return Response.json(failure("unavailable"), { status: 503, headers: NO_STORE });

  return new Response(`${JSON.stringify(data, null, 2)}\n`, {
    headers: {
      ...NO_STORE,
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="codebuddy-data-${data.exportedAt.slice(0, 10)}.json"`,
      "X-Content-Type-Options": "nosniff",
    },
  });
}
