import { and, eq } from "drizzle-orm";
import { getSession } from "@/lib/server/auth";
import { getDb } from "@/lib/server/db";
import { json } from "@/lib/server/http";
import { assets } from "@/lib/server/schema";
import { deleteObject } from "@/lib/server/s3";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// DELETE one of the caller's gallery assets (row + S3 object).
export async function DELETE(
  _req: Request,
  { params }: { params: { id: string } }
): Promise<Response> {
  const session = await getSession();
  if (!session) return json({ error: "Not signed in." }, 401);

  const [row] = await getDb()
    .delete(assets)
    .where(and(eq(assets.id, params.id), eq(assets.userId, session.uid)))
    .returning({ s3Key: assets.s3Key });
  if (!row) return json({ error: "Not found." }, 404);

  try {
    await deleteObject(row.s3Key);
  } catch {
    /* row already gone; ignore orphaned object */
  }
  return json({ ok: true });
}
