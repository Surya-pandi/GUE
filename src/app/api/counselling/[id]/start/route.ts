import { NextResponse, after } from "next/server";
import { session } from "@/lib/auth";
import { deliverCounsellingAlerts } from "@/lib/counselling-alerts";

export const runtime = "nodejs";
export const maxDuration = 60;
export async function POST(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const current = await session();
  if (!current) return NextResponse.json({ error: "Sign in to start this session." }, { status: 401 });
  if (!process.env.LIVEKIT_URL || !process.env.LIVEKIT_API_KEY || !process.env.LIVEKIT_API_SECRET || /^[\s.*\u2022\u25cf]+$/.test(process.env.LIVEKIT_API_SECRET)) {
    return NextResponse.json({ error: "Video service setup is incomplete. Configure the LiveKit credentials before starting a call." }, { status: 503 });
  }
  const { id } = await params;
  const { data, error } = await current.supabase.rpc("start_video_counselling", { appointment: id });
  if (error) return NextResponse.json({ error: error.code === "PGRST202" ? "Install the host-started counselling database update first." : error.message }, { status: 409 });
  if (data) after(() => deliverCounsellingAlerts(data));
  return NextResponse.json({ started: true }, { headers: { "Cache-Control": "no-store" } });
}
