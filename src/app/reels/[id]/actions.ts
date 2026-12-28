"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/db/client";
import { idFrom, text, wholeNumber } from "@/server/fields";
import { withUser, type FormState } from "@/server/form";
import {
  deletePart,
  deleteReel,
  MAX_LENGTH,
  movePart,
  rewritePart,
  savePart,
} from "@/server/scripts";
import { storage } from "@/server/storage";
import { writer } from "@/server/writer";

const refresh = () => revalidatePath("/reels", "layout");

export async function save(_state: FormState, form: FormData): Promise<FormState> {
  let saved = false;
  const state = await withUser(async (user) => {
    // Also when it fails, so that a page that was out of date catches up.
    refresh();
    const partId = idFrom(form, "part");
    const version = await savePart(
      db(),
      user.id,
      { partId, version: wholeNumber(form, "version") },
      {
        words: text(form, "words", MAX_LENGTH.words),
        shot: text(form, "shot", MAX_LENGTH.shot),
        framing: text(form, "framing", MAX_LENGTH.framing),
        targetSeconds: wholeNumber(form, "targetSeconds"),
      },
    );
    saved = true;
    if (form.get("intent") !== "rewrite") return "Saved.";
    await rewritePart(db(), user.id, { partId, version }, text(form, "request"), writer());
    return "Rewritten.";
  });
  // The typing is saved even when the rewrite after it fails.
  return saved ? { ...state, caughtUp: true } : state;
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
