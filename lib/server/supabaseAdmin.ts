import { createClient, type SupabaseClient } from "@supabase/supabase-js";

// Server-only Supabase helpers for admin features. Uses the SECRET key, which
// bypasses row-level security, so callers MUST be verified as admins first.

const URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const ANON = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const SECRET = process.env.SUPABASE_SECRET_KEY;

export function adminConfigured(): boolean {
  return Boolean(URL && SECRET);
}

/** Comma-separated allowlist of admin emails (NEXT_PUBLIC_ADMIN_EMAILS). */
function adminEmails(): string[] {
  return (process.env.NEXT_PUBLIC_ADMIN_EMAILS ?? "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
}

export function isAdminEmail(email: string | null | undefined): boolean {
  if (!email) return false;
  return adminEmails().includes(email.toLowerCase());
}

/** Service-role client (bypasses RLS). Only use after verifying admin. */
export function serviceClient(): SupabaseClient | null {
  if (!URL || !SECRET) return null;
  return createClient(URL, SECRET, { auth: { persistSession: false, autoRefreshToken: false } });
}

/** Whether a user id / email is listed in the Supabase `admins` table. */
async function isAdminInDb(userId: string, email: string | null): Promise<boolean> {
  const sb = serviceClient();
  if (!sb) return false;
  let q = sb.from("admins").select("user_id").limit(1);
  q = email ? q.or(`user_id.eq.${userId},email.eq.${email.toLowerCase()}`) : q.eq("user_id", userId);
  const { data, error } = await q;
  if (error) return false; // table may not exist yet — fall back to the env allowlist
  return (data?.length ?? 0) > 0;
}

/**
 * Verify a request's bearer token and return the admin's email, or null if the
 * token is invalid / the user is not an admin. Admin status is granted by EITHER
 * a row in the Supabase `admins` table (preferred — manageable from any PC) OR
 * the NEXT_PUBLIC_ADMIN_EMAILS allowlist (bootstrap fallback).
 */
export async function verifyAdmin(req: Request): Promise<string | null> {
  if (!URL || !ANON) return null;
  const auth = req.headers.get("authorization") ?? "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7) : "";
  if (!token) return null;
  const sb = createClient(URL, ANON, { auth: { persistSession: false } });
  const { data, error } = await sb.auth.getUser(token);
  if (error || !data.user) return null;
  const email = data.user.email ?? null;
  if (isAdminEmail(email)) return email;
  if (await isAdminInDb(data.user.id, email)) return email;
  return null;
}
