"use client";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";

// Optional Supabase integration for multi-user export history + auth. Stays
// fully dormant (the app falls back to localStorage) until the project env vars
// are set — see .env.example and supabase/schema.sql.

const URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const ANON = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

let client: SupabaseClient | null = null;

export function isSupabaseConfigured(): boolean {
  return Boolean(URL && ANON);
}

export function getSupabase(): SupabaseClient | null {
  if (!isSupabaseConfigured()) return null;
  if (!client) {
    client = createClient(URL as string, ANON as string, {
      auth: { persistSession: true, autoRefreshToken: true },
    });
  }
  return client;
}

/** Current signed-in user id, or null (not configured / signed out). */
export async function currentUserId(): Promise<string | null> {
  const sb = getSupabase();
  if (!sb) return null;
  const { data } = await sb.auth.getUser();
  return data.user?.id ?? null;
}

export async function currentUserEmail(): Promise<string | null> {
  const sb = getSupabase();
  if (!sb) return null;
  const { data } = await sb.auth.getUser();
  return data.user?.email ?? null;
}

/** Current session access token (for authenticating admin API calls). */
export async function accessToken(): Promise<string | null> {
  const sb = getSupabase();
  if (!sb) return null;
  const { data } = await sb.auth.getSession();
  return data.session?.access_token ?? null;
}

/** Whether an email is an allow-listed admin (client-side gate; server enforces). */
export function isAdminEmail(email: string | null): boolean {
  if (!email) return false;
  const list = (process.env.NEXT_PUBLIC_ADMIN_EMAILS ?? "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  return list.includes(email.toLowerCase());
}

/** Send a passwordless magic-link sign-in email. */
export async function signInWithEmail(email: string): Promise<{ error: string | null }> {
  const sb = getSupabase();
  if (!sb) return { error: "Supabase is not configured." };
  const { error } = await sb.auth.signInWithOtp({
    email,
    options: { emailRedirectTo: typeof window !== "undefined" ? window.location.href : undefined },
  });
  return { error: error?.message ?? null };
}

/** Email + password sign-in. */
export async function signInWithPassword(
  email: string,
  password: string
): Promise<{ error: string | null }> {
  const sb = getSupabase();
  if (!sb) return { error: "Supabase is not configured." };
  const { error } = await sb.auth.signInWithPassword({ email, password });
  return { error: error?.message ?? null };
}

/** Create an account with email + password. */
export async function signUpWithPassword(
  email: string,
  password: string
): Promise<{ error: string | null; needsConfirmation: boolean }> {
  const sb = getSupabase();
  if (!sb) return { error: "Supabase is not configured.", needsConfirmation: false };
  const { data, error } = await sb.auth.signUp({ email, password });
  // when email confirmation is on, a user is returned without an active session
  const needsConfirmation = !error && !!data.user && !data.session;
  return { error: error?.message ?? null, needsConfirmation };
}

export async function signOut(): Promise<void> {
  await getSupabase()?.auth.signOut();
}

const EXPORT_BUCKET = "exports";

/**
 * Upload exported files to the user's folder in Storage. Returns the folder
 * path on success, or null (failure / not signed in) so callers degrade
 * gracefully — history is still saved either way.
 */
export async function uploadExportFiles(
  files: { name: string; blob: Blob }[]
): Promise<string | null> {
  const sb = getSupabase();
  const userId = await currentUserId();
  if (!sb || !userId || files.length === 0) return null;
  const folder = `${userId}/${Date.now().toString(36)}`;
  try {
    for (const f of files) {
      const { error } = await sb.storage
        .from(EXPORT_BUCKET)
        .upload(`${folder}/${f.name}`, f.blob, {
          contentType: f.blob.type || "application/octet-stream",
          upsert: true,
        });
      if (error) return null;
    }
    return folder;
  } catch {
    return null;
  }
}

/** Signed URLs (60 min) for every file in a stored export folder. */
export async function signedUrlsForFolder(
  folder: string
): Promise<{ name: string; url: string }[]> {
  const sb = getSupabase();
  if (!sb) return [];
  const { data: list } = await sb.storage.from(EXPORT_BUCKET).list(folder);
  if (!list) return [];
  const out: { name: string; url: string }[] = [];
  for (const obj of list) {
    const { data } = await sb.storage
      .from(EXPORT_BUCKET)
      .createSignedUrl(`${folder}/${obj.name}`, 3600);
    if (data?.signedUrl) out.push({ name: obj.name, url: data.signedUrl });
  }
  return out;
}

/** Subscribe to sign-in/out; returns an unsubscribe function. */
export function onAuthChange(cb: (email: string | null) => void): () => void {
  const sb = getSupabase();
  if (!sb) return () => {};
  const { data } = sb.auth.onAuthStateChange((_event, session) => {
    cb(session?.user?.email ?? null);
  });
  return () => data.subscription.unsubscribe();
}
