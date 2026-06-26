import { desc, eq } from "drizzle-orm";
import { getSession } from "@/lib/server/auth";
import { getDb } from "@/lib/server/db";
import { json } from "@/lib/server/http";
import { assets } from "@/lib/server/schema";
import { presignGet } from "@/lib/server/s3";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET: the signed-in user's gallery (cross-device, permanent). Each item gets a
// fresh short-TTL presigned URL for rendering/download.
export async function GET(): Promise<Response> {
  const session = await getSession();
  if (!session) return json({ error: "Not signed in." }, 401);

  const rows = await getDb()
    .select()
    .from(assets)
    .where(eq(assets.userId, session.uid))
    .orderBy(desc(assets.createdAt));

  const items = await Promise.all(
    rows.map(async (r) => ({
      id: r.id,
      name: r.name,
      mimeType: r.mimeType,
      naturalWidth: r.naturalWidth,
      naturalHeight: r.naturalHeight,
      sizeBytes: r.sizeBytes,
      dpi: r.dpi ?? undefined,
      bgRemoved: r.bgRemoved,
      upscaled: r.upscaled,
      cropped: r.cropped,
      textRemoved: r.textRemoved,
      createdAt: new Date(r.createdAt).getTime(),
      url: await presignGet(r.s3Key),
    }))
  );
  return json({ assets: items });
}

// POST: record an asset row after the browser has uploaded bytes to S3 via a
// presigned PUT. The s3Key must live under the caller's own prefix.
export async function POST(req: Request): Promise<Response> {
  const session = await getSession();
  if (!session) return json({ error: "Not signed in." }, 401);

  const b = await req.json().catch(() => ({}));
  const prefix = `users/${session.uid}/`;
  if (typeof b.s3Key !== "string" || !b.s3Key.startsWith(prefix)) {
    return json({ error: "Invalid storage key." }, 400);
  }
  const [row] = await getDb()
    .insert(assets)
    .values({
      userId: session.uid,
      name: String(b.name ?? "Image").slice(0, 200),
      s3Key: b.s3Key,
      mimeType: String(b.mimeType ?? "image/png"),
      naturalWidth: Number(b.naturalWidth) || 0,
      naturalHeight: Number(b.naturalHeight) || 0,
      sizeBytes: Number(b.sizeBytes) || 0,
      dpi: b.dpi != null ? Number(b.dpi) : null,
      bgRemoved: Boolean(b.bgRemoved),
      upscaled: Boolean(b.upscaled),
      cropped: Boolean(b.cropped),
      textRemoved: Boolean(b.textRemoved),
    })
    .returning({ id: assets.id });
  return json({ id: row.id, url: await presignGet(b.s3Key) }, 201);
}
