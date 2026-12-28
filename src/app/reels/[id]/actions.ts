"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/db/client";
import { idFrom, text, wholeNumber } from "@/server/fields";
import { withUser, type FormState } from "@/server/form";
import { deletePart, deleteReel, movePart, rewritePart, savePart } from "@/server/scripts";
import { storage } from "@/server/storage";
import { writer } from "@/server/writer";

const refresh = () => revalidatePath("/reels", "layout");

export async function save(_state: FormState, form: FormData): Promise<FormState> {
  return withUser(async (user) => {
    const part = idFrom(form, "part");
    await savePart(db(), user.id, part, {
      words: text(form, "words", 2000),
      shot: text(form, "shot"),
      framing: text(form, "framing"),
      targetSeconds: wholeNumber(form, "targetSeconds"),
    });
    refresh();
    if (form.get("intent") !== "rewrite") return "Saved.";
    await rewritePart(db(), user.id, part, text(form, "request"), writer());
    return "Rewritten.";
  });
}

export async function move(_state: FormState, form: FormData): Promise<FormState> {
  return withUser(async (user) => {
    await movePart(db(), user.id, idFrom(form, "part"), form.get("by") === "up" ? -1 : 1);
    refresh();
  });
}

export async function removePart(_state: FormState, form: FormData): Promise<FormState> {
  return withUser(async (user) => {
    await deletePart(db(), storage(), user.id, idFrom(form, "part"), wholeNumber(form, "takes"));
    refresh();
  });
}

export async function removeReel(_state: FormState, form: FormData): Promise<FormState> {
  return withUser(async (user) => {
    await deleteReel(db(), storage(), user.id, idFrom(form, "reel"));
    refresh();
    redirect("/reels");
  });
}
