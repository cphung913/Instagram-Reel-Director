import { appVersion } from "@/lib/version";

export const dynamic = "force-dynamic";

export async function GET() {
  return Response.json({ status: "ok", version: await appVersion() });
}
