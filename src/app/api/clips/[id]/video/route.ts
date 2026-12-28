import { db } from "@/db/client";
import { getClip, videoKey } from "@/server/clips";
import { isId } from "@/server/fields";
import { sendVideo } from "@/server/send-file";
import { currentUser } from "@/server/session";
import { storage } from "@/server/storage";

export async function GET(request: Request, { params }: RouteContext<"/api/clips/[id]/video">) {
  const user = await currentUser();
  const { id } = await params;
  const clip = user && isId(id) ? await getClip(db(), user.id, id) : null;
  if (clip?.status !== "ready") return new Response("Not found", { status: 404 });
  return sendVideo(storage(), videoKey(clip), request);
}
