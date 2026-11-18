import { NextResponse } from "next/server";
import { session } from "@/lib/auth";

export const runtime = "nodejs";

export async function POST(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const current = await session();
  if (!current) return NextResponse.json({ error: "Sign in to extend this session." }, { status: 401 });
  const { id } = await params;
  const { error } = await current.supabase.rpc("extend_video_counselling", { appointment: id });
  if (error) return NextResponse.json({ error: error.message }, { status: 403 });
  const { data, error: readError } = await current.supabase.from("counselling_appointments").select("live_ends_at").eq("id", id).single();
  if (readError || !data) return NextResponse.json({ error: "Session was extended but its new end time could not be loaded." }, { status: 500 });
  return NextResponse.json({ endsAt: data.live_ends_at }, { headers: { "Cache-Control": "no-store" } });
}
