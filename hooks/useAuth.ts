"use client";

import { useEffect, useState } from "react";
import {
  currentUserEmail,
  isSupabaseConfigured,
  onAuthChange,
} from "@/lib/supabase";

/**
 * Tracks the signed-in user's email (or null) and whether auth is available.
 * Keeps in sync via Supabase's auth-state subscription.
 */
export function useAuth() {
  const configured = isSupabaseConfigured();
  const [email, setEmail] = useState<string | null>(null);
  const [loading, setLoading] = useState(configured);

  useEffect(() => {
    if (!configured) {
      setLoading(false);
      return;
    }
    let active = true;
    currentUserEmail().then((e) => {
      if (active) {
        setEmail(e);
        setLoading(false);
      }
    });
    const unsub = onAuthChange((e) => active && setEmail(e));
    return () => {
      active = false;
      unsub();
    };
  }, [configured]);

  return { configured, email, loading, signedIn: !!email };
}
