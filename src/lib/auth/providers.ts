import "server-only";
import { cacheLife } from "next/cache";
import { getSupabaseConfig } from "@/lib/auth/config";
import { OAUTH_PROVIDERS, type OAuthProvider } from "@/lib/auth/oauth";

/**
 * Which sign-in providers are switched on in Supabase, so the buttons only
 * appear once they work. Supabase is asked at most every few minutes.
 */
export async function enabledProviders(): Promise<OAuthProvider[]> {
  "use cache";
  cacheLife("minutes");
  const config = getSupabaseConfig();
  if (!config) return [];
  try {
    const res = await fetch(`${config.url}/auth/v1/settings`, { headers: { apikey: config.publishableKey } });
    if (!res.ok) return [];
    const settings: { external?: Record<string, boolean> } = await res.json();
    return OAUTH_PROVIDERS.filter((provider) => settings.external?.[provider] === true);
  } catch {
    return [];
  }
}
