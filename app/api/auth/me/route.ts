import { getSession, isAdmin } from "@/lib/server/auth";
import { json } from "@/lib/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(): Promise<Response> {
  const session = await getSession();
  if (!session) return json({ user: null });
  return json({ user: { email: session.email, admin: await isAdmin(session.email) } });
}
