"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/db/client";
import { idFrom, text } from "@/server/fields";
import { withUser, type FormState } from "@/server/form";
import { addTypedIdea, decideIdea, suggestIdeas } from "@/server/ideas";
import { createReel } from "@/server/scripts";
import { writer } from "@/server/writer";

export async function suggest(): Promise<FormState> {
  return withUser(async (user) => {
    await suggestIdeas(db(), user.id, writer());
    revalidatePath("/ideas");
  });
}

export async function decide(_state: FormState, form: FormData): Promise<FormState> {
  return withUser(async (user) => {
    const decision = form.get("decision") === "accepted" ? "accepted" : "rejected";
    await decideIdea(db(), user.id, idFrom(form, "idea"), decision, text(form, "reason") || null);
    revalidatePath("/ideas");
  });
}

export async function addOwn(_state: FormState, form: FormData): Promise<FormState> {
  return withUser(async (user) => {
    const idea = await addTypedIdea(db(), user.id, text(form, "hook"));
    revalidatePath("/ideas");
    if (form.get("next") === "write")
      redirect(`/reels/${await createReel(db(), user.id, idea, writer())}`);
    return "Added to your saved ideas.";
  });
}

export async function write(_state: FormState, form: FormData): Promise<FormState> {
  return withUser(async (user) => {
    redirect(`/reels/${await createReel(db(), user.id, idFrom(form, "idea"), writer())}`);
  });
}
