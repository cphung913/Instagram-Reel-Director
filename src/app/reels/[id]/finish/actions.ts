"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/db/client";
import { startExport } from "@/server/exports";
import { idFrom } from "@/server/fields";
import { withUser, type FormState } from "@/server/form";
import { queue } from "@/server/queue";

export async function buildReel(_state: FormState, form: FormData): Promise<FormState> {
  return withUser(async (user) => {
    const captions = form.get("captions") === "yes";
    await startExport(db(), queue, user.id, idFrom(form, "reel"), { captions });
    revalidatePath("/reels", "layout");
  });
}
