import { SHEET_WIDTH_IN } from "./presets";
import {
  currentUserEmail,
  currentUserId,
  getSupabase,
  isSupabaseConfigured,
} from "./supabase";
import type { CanvasElement } from "./types";

// Lightweight, localStorage-backed log of recent exports. We store a small
// snapshot (per-sheet config + element geometry, no image bytes) so a previous
// export can be re-generated/re-downloaded from the current asset library —
// without bloating storage with multi-MB blobs.

const STORAGE_KEY = "gangsheet-export-history-v1";
const RETENTION_MS = 7 * 24 * 60 * 60 * 1000; // last 7 days
const MAX_RECORDS = 60;

export interface ExportSheetSnapshot {
  heightIn: number;
  /** Background colour at export time (null = transparent). */
  background: string | null;
  dpi: number;
  elements: CanvasElement[];
}

export interface ExportRecord {
  id: string;
  /** Unique human-readable order id (GS-YYYYMMDD-XXXX). */
  orderId: string;
  name: string;
  createdAt: number;
  format: "png" | "pdf";
  dpi: number;
  includeBackground: boolean;
  cropMarks: boolean;
  includeBleed: boolean;
  widthIn: number; // always 22.5
  heights: number[]; // per-sheet heights
  itemCount: number;
  sheetCount: number;
  snapshot: ExportSheetSnapshot[];
  /** Folder in the "exports" Storage bucket, if the files were stored. */
  storagePath?: string | null;
}

function read(): ExportRecord[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as ExportRecord[]) : [];
  } catch {
    return [];
  }
}

function write(records: ExportRecord[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(records));
  } catch {
    // quota — drop the oldest half and retry once
    try {
      window.localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify(records.slice(0, Math.ceil(records.length / 2)))
      );
    } catch {
      /* give up silently */
    }
  }
}

/** Records from the last 7 days, newest first (also prunes expired ones). */
export function loadExportHistory(): ExportRecord[] {
  const cutoff = Date.now() - RETENTION_MS;
  const fresh = read()
    .filter((r) => r.createdAt >= cutoff)
    .sort((a, b) => b.createdAt - a.createdAt);
  return fresh;
}

export function addExportRecord(
  record: Omit<ExportRecord, "id" | "createdAt" | "widthIn">
): ExportRecord {
  const full: ExportRecord = {
    ...record,
    id: Date.now().toString(36) + Math.random().toString(36).slice(2, 8),
    createdAt: Date.now(),
    widthIn: SHEET_WIDTH_IN,
  };
  const cutoff = Date.now() - RETENTION_MS;
  const next = [full, ...read().filter((r) => r.createdAt >= cutoff)].slice(
    0,
    MAX_RECORDS
  );
  write(next);
  return full;
}

export function clearExportHistory(): void {
  write([]);
}

export function formatExportDate(ts: number): string {
  return new Date(ts).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

// ---------------------------------------------------------------------------
// Pluggable backend: Supabase (multi-user, when configured + signed in) with a
// localStorage fallback. The UI calls the async functions below; they pick the
// right store at runtime.
// ---------------------------------------------------------------------------

type Row = {
  id: string;
  order_id: string | null;
  name: string;
  created_at: string;
  format: "png" | "pdf";
  dpi: number;
  include_background: boolean;
  crop_marks: boolean;
  include_bleed: boolean;
  width_in: number;
  heights: number[];
  item_count: number;
  sheet_count: number;
  storage_path: string | null;
  snapshot: ExportSheetSnapshot[];
};

function rowToRecord(r: Row): ExportRecord {
  return {
    id: r.id,
    orderId: r.order_id ?? "",
    name: r.name,
    createdAt: new Date(r.created_at).getTime(),
    format: r.format,
    dpi: r.dpi,
    includeBackground: r.include_background,
    cropMarks: r.crop_marks,
    includeBleed: r.include_bleed,
    widthIn: r.width_in,
    heights: r.heights,
    itemCount: r.item_count,
    sheetCount: r.sheet_count,
    snapshot: r.snapshot,
    storagePath: r.storage_path,
  };
}

/** True when history is backed by Supabase (configured + a user is signed in). */
export async function usingRemoteHistory(): Promise<boolean> {
  return isSupabaseConfigured() && (await currentUserId()) !== null;
}

/** Load the last 7 days of exports from the active backend (newest first). */
export async function getExportHistory(): Promise<ExportRecord[]> {
  const sb = getSupabase();
  const userId = await currentUserId();
  if (sb && userId) {
    const cutoff = new Date(Date.now() - RETENTION_MS).toISOString();
    const { data, error } = await sb
      .from("export_history")
      .select("*")
      .gte("created_at", cutoff)
      .order("created_at", { ascending: false });
    if (!error && data) return (data as Row[]).map(rowToRecord);
  }
  return loadExportHistory();
}

/** Persist an export to the active backend. */
export async function saveExportRecord(
  record: Omit<ExportRecord, "id" | "createdAt" | "widthIn">
): Promise<void> {
  const sb = getSupabase();
  const userId = await currentUserId();
  if (sb && userId) {
    const email = await currentUserEmail();
    const base = {
      user_id: userId,
      user_email: email,
      name: record.name,
      format: record.format,
      dpi: record.dpi,
      include_background: record.includeBackground,
      crop_marks: record.cropMarks,
      include_bleed: record.includeBleed,
      width_in: SHEET_WIDTH_IN,
      heights: record.heights,
      item_count: record.itemCount,
      sheet_count: record.sheetCount,
      storage_path: record.storagePath ?? null,
      snapshot: record.snapshot,
    };
    // Insert with the order_id; if that column hasn't been added to an existing
    // table yet, retry without it so saving never regresses (run the ALTER in
    // supabase/schema.sql to start persisting order ids).
    let { error } = await sb
      .from("export_history")
      .insert({ ...base, order_id: record.orderId });
    if (error && isMissingColumnError(error, "order_id")) {
      ({ error } = await sb.from("export_history").insert(base));
    }
    if (!error) return;
  }
  addExportRecord(record);
}

/** Whether a PostgREST error is "column not found" for the given column. */
function isMissingColumnError(error: { code?: string; message?: string }, column: string): boolean {
  return error.code === "PGRST204" || Boolean(error.message?.includes(column));
}

/** Clear history in the active backend. */
export async function clearExportHistoryAll(): Promise<void> {
  const sb = getSupabase();
  const userId = await currentUserId();
  if (sb && userId) {
    await sb.from("export_history").delete().eq("user_id", userId);
    return;
  }
  clearExportHistory();
}
