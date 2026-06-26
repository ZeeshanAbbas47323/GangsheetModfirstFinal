import { getSession } from "@/lib/server/auth";
import { json } from "@/lib/server/http";
import { presignPut } from "@/lib/server/s3";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const EXT: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "image/svg+xml": "svg",
};

// POST: hand the browser a presigned PUT URL so it can upload bytes straight to
// S3 (never through the app server). The key is always under the user's prefix.
export async function POST(req: Request): Promise<Response> {
  const session = await getSession();
  if (!session) return json({ error: "Not signed in." }, 401);

  const b = await req.json().catch(() => ({}));
  const contentType = String(b.contentType ?? "");
  const ext = EXT[contentType];
  if (!ext) return json({ error: "Unsupported image type." }, 400);

  const rand = globalThis.crypto.randomUUID();
  const key = `users/${session.uid}/${rand}.${ext}`;
  return json({ s3Key: key, url: await presignPut(key, contentType) });
}
