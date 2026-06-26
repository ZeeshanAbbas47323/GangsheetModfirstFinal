import { NextResponse } from "next/server";
import { serviceClient, verifyAdmin } from "@/lib/server/supabaseAdmin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Admin-only: returns signed download URLs for every file in a stored export
 * folder (path = "{user_id}/{folder}"). Uses the service-role key so admins can
 * fetch any user's files.
 */
export async function GET(req: Request): Promise<NextResponse> {
  const adminEmail = await verifyAdmin(req);
  if (!adminEmail) {
    return NextResponse.json({ error: "Not authorized." }, { status: 403 });
  }
  const folder = new URL(req.url).searchParams.get("path") ?? "";
  if (!folder || folder.includes("..")) {
    return NextResponse.json({ error: "Invalid path." }, { status: 400 });
  }
  const sb = serviceClient();
  if (!sb) {
    return NextResponse.json({ error: "Server not configured." }, { status: 503 });
  }

  const { data: list, error } = await sb.storage.from("exports").list(folder);
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  const files: { name: string; url: string }[] = [];
  for (const obj of list ?? []) {
    const { data } = await sb.storage
      .from("exports")
      .createSignedUrl(`${folder}/${obj.name}`, 3600);
    if (data?.signedUrl) files.push({ name: obj.name, url: data.signedUrl });
  }
  return NextResponse.json({ files });
}
