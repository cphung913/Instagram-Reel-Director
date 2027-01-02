"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/db/client";
import { askForCritique, chooseClip, deleteClip, retryClip } from "@/server/clips";
import { idFrom } from "@/server/fields";
import { withUser, type FormState } from "@/server/form";
import { queue } from "@/server/queue";
import { storage } from "@/server/storage";

export async function choose(_state: FormState, form: FormData): Promise<FormState> {
  return withUser(async (user) => {
    await chooseClip(db(), user.id, idFrom(form, "clip"));
    revalidatePath("/reels", "layout");
  });
}

export async function retry(_state: FormState, form: FormData): Promise<FormState> {
  return withUser(async (user) => {
    await retryClip(db(), queue, user.id, idFrom(form, "clip"));
    revalidatePath("/reels", "layout");
  });
}

export async function critique(_state: FormState, form: FormData): Promise<FormState> {
  return withUser(async (user) => {
    await askForCritique(db(), queue, user.id, idFrom(form, "clip"));
    revalidatePath("/reels", "layout");
  });
}

export async function remove(_state: FormState, form: FormData): Promise<FormState> {
  return withUser(async (user) => {
    await deleteClip(db(), storage(), user.id, idFrom(form, "clip"));
    revalidatePath("/reels", "layout");
  });
}
