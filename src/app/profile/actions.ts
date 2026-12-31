"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/db/client";
import { env } from "@/env";
import { text } from "@/server/fields";
import { withUser, type FormState } from "@/server/form";
import { instagram } from "@/server/instagram";
import { deleteAccount, importPastReels, saveProfile } from "@/server/profiles";
import { session } from "@/server/session";
import { storage } from "@/server/storage";
import { writer } from "@/server/writer";

export async function readReels(): Promise<FormState> {
  const result = await withUser(async (user) => {
    const { count, refused } = await importPastReels(db(), user, {
      instagram: instagram(),
      // Asked for only when there is a profile to draft, so reading works without Claude.
      get writer() {
        return writer();
      },
      encryptionKey: env().TOKEN_ENCRYPTION_KEY,
    });
    if (!count)
      return "There are no reels on this account yet, and that's fine. Your ideas will come from your answers below.";
    const missing = refused.length
      ? ` For some of them, this didn't come through from Instagram: ${refused.join(", ")}.`
      : "";
    return `Read ${count} recent reels.${missing}`;
  });
  // Also when it fails, because the reels are saved before the profile is drafted.
  revalidatePath("/profile");
  return result;
}

export async function save(_state: FormState, form: FormData): Promise<FormState> {
  return withUser(async (user) => {
    await saveProfile(
      db(),
      user.id,
      {
        topics: text(form, "topics"),
        background: text(form, "background"),
        audience: text(form, "audience"),
        audienceQuestions: text(form, "audienceQuestions"),
        style: text(form, "style"),
        opinions: text(form, "opinions"),
        goal: text(form, "goal"),
        filming: text(form, "filming"),
        avoid: text(form, "avoid"),
      },
      form.has("tasteShown")
        ? { shown: text(form, "tasteShown", 5000), text: text(form, "tasteSummary", 2000) }
        : undefined,
    );
    // Before leaving, or the back button would show the page from before the save.
    revalidatePath("/profile");
    if (form.get("next") === "ideas") redirect("/ideas");
    return "Saved.";
  });
}

export async function removeAccount(): Promise<FormState> {
  return withUser(async (user) => {
    await deleteAccount(db(), storage(), user.id);
    (await session()).destroy();
    redirect("/");
  });
}
