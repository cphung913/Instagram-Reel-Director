import { NextResponse } from "next/server";
import { env } from "@/env";
import { session } from "@/server/session";

export async function POST() {
  (await session()).destroy();
  return NextResponse.redirect(`${env().APP_URL}/`, 303);
}
