"use client";

import { currentUserId, getSupabase } from "./supabase";
import type { LibraryAsset } from "./types";

// User-specific image gallery backed by Supabase Storage + a metadata table.
// Bytes live in the private "gallery" bucket under  {userId}/{assetId}; the
// gallery_assets row carries the dimensions/flags the builder needs. All access
// is scoped to the signed-in user by RLS + per-user storage folder policies
// (see supabase/schema.sql). Everything no-ops gracefully when signed out or
// before the schema has been applied, so the app still works on localStorage.

const BUCKET = "gallery";

type GalleryRow = {
  id: string;
  name: string;
  mime_type: string;
  natural_width: number;
  natural_height: number;
  size_bytes: number;
  dpi: number | null;
  bg_removed: boolean;
  upscaled: boolean;
  cropped: boolean;
  text_removed: boolean;
  storage_path: string;
  created_at: string;
};

async function dataUrlToBlob(dataUrl: string): Promise<Blob> {
  const res = await fetch(dataUrl);
  return res.blob();
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

/** Upload/replace an asset's bytes + metadata in the signed-in user's gallery. */
export async function saveGalleryAsset(asset: LibraryAsset): Promise<void> {
  const sb = getSupabase();
  const userId = await currentUserId();
  if (!sb || !userId) return;
  const path = `${userId}/${asset.id}`;
  try {
    const blob = await dataUrlToBlob(asset.src);
    const { error: upErr } = await sb.storage
      .from(BUCKET)
      .upload(path, blob, { contentType: asset.mimeType || "image/png", upsert: true });
    if (upErr) return;
    await sb.from("gallery_assets").upsert({
      id: asset.id,
      user_id: userId,
      name: asset.name,
      mime_type: asset.mimeType,
      natural_width: asset.naturalWidth,
      natural_height: asset.naturalHeight,
      size_bytes: asset.sizeBytes,
      dpi: asset.dpi ?? null,
      bg_removed: !!asset.bgRemoved,
      upscaled: !!asset.upscaled,
      cropped: !!asset.cropped,
      text_removed: !!asset.textRemoved,
      storage_path: path,
    });
  } catch {
    /* network/permission issue — the local asset still works */
  }
}

/** Update lightweight metadata (e.g. a rename) without re-uploading bytes. */
export async function updateGalleryMeta(
  id: string,
  patch: { name?: string }
): Promise<void> {
  const sb = getSupabase();
  const userId = await currentUserId();
  if (!sb || !userId || patch.name === undefined) return;
  await sb
    .from("gallery_assets")
    .update({ name: patch.name })
    .eq("id", id)
    .eq("user_id", userId);
}

/** Delete an asset (storage object + row) from the signed-in user's gallery. */
export async function deleteGalleryAsset(id: string): Promise<void> {
  const sb = getSupabase();
  const userId = await currentUserId();
  if (!sb || !userId) return;
  try {
    await sb.storage.from(BUCKET).remove([`${userId}/${id}`]);
  } catch {
    /* ignore — drop the row regardless */
  }
  await sb.from("gallery_assets").delete().eq("id", id).eq("user_id", userId);
}

/** Load the signed-in user's gallery as builder-ready assets (data URLs). */
export async function loadGalleryAssets(): Promise<LibraryAsset[]> {
  const sb = getSupabase();
  const userId = await currentUserId();
  if (!sb || !userId) return [];
  const { data, error } = await sb
    .from("gallery_assets")
    .select("*")
    .eq("user_id", userId)
    .order("created_at", { ascending: true });
  if (error || !data) return [];

  const rows = data as GalleryRow[];
  const assets = await Promise.all(
    rows.map(async (r): Promise<LibraryAsset | null> => {
      const { data: blob, error: dlErr } = await sb.storage
        .from(BUCKET)
        .download(r.storage_path);
      if (dlErr || !blob) return null;
      try {
        return {
          id: r.id,
          name: r.name,
          src: await blobToDataUrl(blob),
          naturalWidth: r.natural_width,
          naturalHeight: r.natural_height,
          sizeBytes: r.size_bytes,
          mimeType: r.mime_type,
          createdAt: new Date(r.created_at).getTime(),
          dpi: r.dpi ?? undefined,
          bgRemoved: r.bg_removed,
          upscaled: r.upscaled,
          cropped: r.cropped,
          textRemoved: r.text_removed,
        };
      } catch {
        return null;
      }
    })
  );
  return assets.filter((a): a is LibraryAsset => a !== null);
}
