import { db } from "@/db/client";
import { env } from "@/env";
import { addClip } from "@/server/clips";
import { UserError, userMessage } from "@/server/errors";
import { isId } from "@/server/fields";
import { queue } from "@/server/queue";
import { currentUser } from "@/server/session";
import { storage } from "@/server/storage";
import { limitedBody } from "@/server/upload";

/** Takes one clip as the raw request body, so it never sits in memory whole. */
export async function PUT(request: Request, { params }: RouteContext<"/api/parts/[id]/clips">) {
  const user = await currentUser();
  if (!user) return Response.json({ error: "Please sign in again." }, { status: 401 });
  const { id } = await params;
  if (!isId(id)) return Response.json({ error: "Not found" }, { status: 404 });
  try {
    const body = limitedBody(request, env().MAX_UPLOAD_MB);
    await addClip(db(), { storage: storage(), queue }, user.id, id, body);
    return Response.json({ ok: true }, { status: 201 });
  } catch (error) {
    return Response.json(
      { error: userMessage(error) },
      { status: error instanceof UserError ? 400 : 500 },
    );
  }
}
