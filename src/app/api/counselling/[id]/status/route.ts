import { counsellingSessionState } from "@/lib/video-session-access";
import { NextResponse } from "next/server";
import { session } from "@/lib/auth";
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const current = await session();
  if (!current) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const { id } = await params;
  const { data: appointment, error } = await current.supabase.from("counselling_appointments").select("student_id,status,ends_at,meeting_ended_at,live_ends_at").eq("id", id).maybeSingle();
  if (error || !appointment) return NextResponse.json({ error: "Session unavailable." }, { status: 404 });
  if (appointment.student_id !== current.user.id) {
    const { data: canHost } = await current.supabase.rpc("can_host_video_counselling", { appointment: id });
    if (!canHost) return NextResponse.json({ error: "Participant access required." }, { status: 403 });
  }
  return NextResponse.json({ status: appointment.status, ended: counsellingSessionState(appointment) === "closed", endsAt: appointment.live_ends_at }, { headers: { "Cache-Control": "private, no-store" } });
}
