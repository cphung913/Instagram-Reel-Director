import { z } from "zod";
import { PIECE_BYTES } from "@/clip-size";
import { db } from "@/db/client";
import { addPiece, finishUpload } from "@/server/clips";
import { UserError, userMessage } from "@/server/errors";
import { isId } from "@/server/fields";
import { queue } from "@/server/queue";
import { currentUser } from "@/server/session";
import { storage } from "@/server/storage";
import { limitedBody } from "@/server/upload";

type Context = RouteContext<"/api/parts/[id]/clips/[clip]">;
type Upload = { partId: string; clipId: string };

async function answer(
  { params }: Context,
  run: (userId: string, upload: Upload) => Promise<void>,
): Promise<Response> {
  const user = await currentUser();
  if (!user) return Response.json({ error: "Please sign in again." }, { status: 401 });
  const { id: partId, clip: clipId } = await params;
  if (!isId(partId) || !isId(clipId)) return Response.json({ error: "Not found" }, { status: 404 });
  try {
    await run(user.id, { partId, clipId });
    return Response.json({ ok: true });
  } catch (error) {
    return Response.json(
      { error: userMessage(error) },
      { status: error instanceof UserError ? 400 : 500 },
    );
  }
}

/** Takes one piece of a clip as the raw request body. The browser makes up the clip's ID. */
export const PUT = (request: Request, context: Context) =>
  answer(context, (userId, upload) => {
    const piece = Number(new URL(request.url).searchParams.get("piece") ?? NaN);
    return addPiece(db(), storage(), userId, upload, piece, limitedBody(request, PIECE_BYTES));
  });

const finish = z.object({ bytes: z.int().positive() });

/** Called once every piece is there. */
export const POST = (request: Request, context: Context) =>
  answer(context, async (userId, upload) => {
    const { bytes } = finish.parse(await request.json());
    await finishUpload(db(), { storage: storage(), queue }, userId, { ...upload, bytes });
  });
