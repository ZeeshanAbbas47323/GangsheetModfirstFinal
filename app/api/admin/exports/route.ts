import { NextResponse } from "next/server";
import { serviceClient, verifyAdmin } from "@/lib/server/supabaseAdmin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;

interface ExportRow {
  id: string;
  user_id: string;
  user_email: string | null;
  name: string;
  created_at: string;
  format: string;
  dpi: number;
  item_count: number;
  sheet_count: number;
  heights: number[];
  storage_path: string | null;
}

/**
 * Admin-only: returns every user's export history + shop statistics. The caller
 * must present a valid session token for an allow-listed admin email; data is
 * then read with the service-role key (which bypasses RLS).
 */
export async function GET(req: Request): Promise<NextResponse> {
  const adminEmail = await verifyAdmin(req);
  if (!adminEmail) {
    return NextResponse.json({ error: "Not authorized." }, { status: 403 });
  }

  const sb = serviceClient();
  if (!sb) {
    return NextResponse.json({ error: "Server not configured." }, { status: 503 });
  }

  const { data, error } = await sb
    .from("export_history")
    .select("*")
    .order("created_at", { ascending: false });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  const rows = (data ?? []) as ExportRow[];
  const weekAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
  const stats = {
    totalExports: rows.length,
    totalUsers: new Set(rows.map((r) => r.user_id)).size,
    totalItems: rows.reduce((n, r) => n + (r.item_count || 0), 0),
    totalSheets: rows.reduce((n, r) => n + (r.sheet_count || 0), 0),
    last7Days: rows.filter((r) => new Date(r.created_at).getTime() >= weekAgo).length,
    png: rows.filter((r) => r.format === "png").length,
    pdf: rows.filter((r) => r.format === "pdf").length,
  };

  return NextResponse.json(
    { admin: adminEmail, stats, records: rows },
    { headers: { "Cache-Control": "no-store" } }
  );
}
