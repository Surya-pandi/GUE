import { counsellingSessionState } from "@/lib/video-session-access";
import { AccessToken } from "livekit-server-sdk";
import { NextResponse } from "next/server";
import { session } from "@/lib/auth";
import { hostStartedTokenTtlSeconds } from "@/lib/video-session-access";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const current = await session();
  if (!current) return NextResponse.json({ error: "Sign in to join this appointment." }, { status: 401 });
  const { id } = await params;
  const { data: appointment, error } = await current.supabase
    .from("counselling_appointments")
    .select("id,institution_id,room_name,counsellor_id,student_id,starts_at,ends_at,status,meeting_started_at,meeting_ended_at,live_ends_at")
    .eq("id", id)
    .maybeSingle();
  if (error || !appointment) return NextResponse.json({ error: "Appointment not found." }, { status: 404 });
  const { data: canHost } = await current.supabase.rpc("can_host_video_counselling", { appointment: id });
  const isStudent = appointment.student_id === current.user.id;
  if (!isStudent && !canHost) return NextResponse.json({ error: "You are not a participant in this session." }, { status: 403 });
  if (counsellingSessionState(appointment) === "closed") return NextResponse.json({ error: "This session is closed. Request a new video session." }, { status: 409 });
  const tokenTtlSeconds = hostStartedTokenTtlSeconds(appointment.meeting_started_at, appointment.live_ends_at);
  if (tokenTtlSeconds === null) {
    const error = appointment.live_ends_at ? "The joining window has ended." : "Start this session from the session page before joining.";
    return NextResponse.json({ error }, { status: 403 });
  }
  const livekitUrl = process.env.LIVEKIT_URL;
  const apiKey = process.env.LIVEKIT_API_KEY;
  const apiSecret = process.env.LIVEKIT_API_SECRET;
  if (!livekitUrl || !apiKey || !apiSecret || /^[\s.*\u2022\u25cf]+$/.test(apiSecret)) {
    return NextResponse.json({ error: "Video counselling is not configured yet. Please contact the university." }, { status: 503 });
  }
  try {
    const token = new AccessToken(apiKey, apiSecret, {
      identity: current.user.id,
      name: current.profile.full_name || (isStudent ? "Student" : "University host"),
      ttl: `${tokenTtlSeconds}s`,
      metadata: JSON.stringify({ appointmentId: appointment.id, role: isStudent ? "student" : "counsellor" }),
    });
    token.addGrant({ roomJoin: true, room: appointment.room_name, canPublish: true, canSubscribe: true, canPublishData: true });
    return NextResponse.json({ token: await token.toJwt(), serverUrl: livekitUrl, startsAt: appointment.meeting_started_at, endsAt: appointment.live_ends_at }, {
      headers: { "Cache-Control": "private, no-store, max-age=0" },
    });
  } catch {
    return NextResponse.json({ error: "Could not start the video session." }, { status: 503 });
  }
}
