import { db } from "@/db/client";
import { exportKey, fileName, getExport } from "@/server/exports";
import { isId } from "@/server/fields";
import { sendVideo } from "@/server/send-file";
import { currentUser } from "@/server/session";
import { storage } from "@/server/storage";

export async function GET(request: Request, { params }: RouteContext<"/api/exports/[id]/video">) {
  const user = await currentUser();
  const { id } = await params;
  const found = user && isId(id) ? await getExport(db(), user.id, id) : null;
  if (found?.made.status !== "ready") return new Response("Not found", { status: 404 });
  const download = new URL(request.url).searchParams.has("download");
  const name = download ? fileName(found.title) : undefined;
  return sendVideo(storage(), exportKey(found.made), request, name);
}
