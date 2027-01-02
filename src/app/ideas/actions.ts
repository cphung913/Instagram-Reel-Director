"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { stepPath } from "@/components/reel-steps";
import { db } from "@/db/client";
import { idFrom, text } from "@/server/fields";
import { withUser, type FormState } from "@/server/form";
import { addTypedIdea, decideIdea, deleteIdea, suggestIdeas } from "@/server/ideas";
import { createReel } from "@/server/scripts";
import { writer } from "@/server/writer";

async function film(userId: string, idea: string, reason?: string | null): Promise<never> {
  const reelId = await createReel(db(), userId, idea, writer(), reason);
  revalidatePath("/ideas");
  redirect(stepPath(reelId, "film"));
}

export async function suggest(): Promise<FormState> {
  return withUser(async (user) => {
    await suggestIdeas(db(), user.id, writer());
    revalidatePath("/ideas");
  });
}

export async function decide(_state: FormState, form: FormData): Promise<FormState> {
  return withUser(async (user) => {
    const [idea, reason] = [idFrom(form, "idea"), text(form, "reason") || null];
    if (form.get("decision") === "film") await film(user.id, idea, reason);
    const decision = form.get("decision") === "accepted" ? "accepted" : "rejected";
    await decideIdea(db(), user.id, idea, decision, reason);
    revalidatePath("/ideas");
  });
}

export async function addOwn(_state: FormState, form: FormData): Promise<FormState> {
  return withUser(async (user) => {
    const idea = await addTypedIdea(db(), user.id, text(form, "hook"));
    revalidatePath("/ideas");
    if (form.get("next") === "film") await film(user.id, idea);
    return "Added to your saved ideas.";
  });
}

export async function remove(_state: FormState, form: FormData): Promise<FormState> {
  return withUser(async (user) => {
    await deleteIdea(db(), user.id, idFrom(form, "idea"));
    revalidatePath("/ideas");
  });
}
