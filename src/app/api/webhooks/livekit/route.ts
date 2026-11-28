import { counsellingSessionState } from "@/lib/video-session-access";
import { RoomServiceClient, WebhookReceiver } from "livekit-server-sdk";
import { NextResponse } from "next/server";
import { serviceDb } from "@/lib/supabase/admin";
import { revalidatePath } from "next/cache";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const apiKey = process.env.LIVEKIT_API_KEY;
  const apiSecret = process.env.LIVEKIT_API_SECRET;
  if (!apiKey || !apiSecret) return NextResponse.json({ error: "Webhook is not configured." }, { status: 503 });
  const raw = await request.text();
  let event;
  try {
    const receiver = new WebhookReceiver(apiKey, apiSecret);
    event = await receiver.receive(raw, request.headers.get("authorization") || undefined);
  } catch {
    return NextResponse.json({ error: "Invalid webhook signature." }, { status: 401 });
  }
  const roomName = event.room?.name;
  if (!roomName) return NextResponse.json({ received: true });
  const admin = serviceDb();
  const { data: appointment, error } = await admin.from("counselling_appointments")
    .select("id,institution_id,student_id,counsellor_id,status,student_attended,counsellor_attended,meeting_started_at,meeting_ended_at,ends_at,live_ends_at")
    .eq("room_name", roomName).maybeSingle();
  if (error) return NextResponse.json({ error: "Appointment lookup failed." }, { status: 503 });
  if (!appointment) return NextResponse.json({ received: true });
  // A previously issued token must not keep a recreated, ended room alive.
  if ((counsellingSessionState(appointment) === "closed")
    && ["room_started", "participant_joined"].includes(event.event)) {
    const url = process.env.LIVEKIT_URL;
    if (!url) return NextResponse.json({ error: "Room cleanup is not configured." }, { status: 503 });
    try {
      await new RoomServiceClient(url, apiKey, apiSecret).deleteRoom(roomName);
    } catch (error) {
      if (!(error && typeof error === "object" && "code" in error && error.code === "not_found")) {
        return NextResponse.json({ error: "Closed room cleanup must be retried." }, { status: 503 });
      }
    }
    return NextResponse.json({ received: true });
  }
  const identity = event.participant?.identity;
  if (event.event === "participant_joined" && identity && appointment.status === "confirmed") {
    const student = identity === appointment.student_id;
    let assignedCounsellor = false;
    if (!student) {
      const { data: assigned } = await admin.from("counsellors").select("user_id").eq("id", appointment.counsellor_id).maybeSingle();
      assignedCounsellor = assigned?.user_id === identity;
      if (!appointment.counsellor_id) {
        // Only a server-issued host token can mark university attendance.
        try {
          const metadata = JSON.parse(event.participant?.metadata || "{}");
          assignedCounsellor = metadata.appointmentId === appointment.id && metadata.role === "counsellor";
        } catch { assignedCounsellor = false; }
      }
    }
    const attended = student || assignedCounsellor;
    if (attended) {
      const { error: updateError } = await admin.from("counselling_appointments").update({
        meeting_started_at: appointment.meeting_started_at || new Date().toISOString(),
        ...(student ? { student_attended: true } : { counsellor_attended: true }),
        updated_at: new Date().toISOString(),
      }).eq("id", appointment.id).eq("status", "confirmed");
      if (updateError) return NextResponse.json({ error: "Attendance could not be recorded." }, { status: 503 });
    }
  } else if (event.event === "room_finished") {
    const { data: latest, error: latestError } = await admin.from("counselling_appointments")
      .select("student_attended,counsellor_attended,meeting_started_at,status")
      .eq("id", appointment.id).maybeSingle();
    if (latestError) return NextResponse.json({ error: "Session state could not be loaded." }, { status: 503 });
    if (latest?.status === "confirmed") {
      const sessionStarted = !!latest.meeting_started_at || latest.student_attended || latest.counsellor_attended;
      const { error: updateError } = await admin.from("counselling_appointments").update({
        meeting_ended_at: new Date().toISOString(),
        ...(sessionStarted ? { status: "completed" } : {}),
        updated_at: new Date().toISOString(),
      }).eq("id", appointment.id).eq("status", "confirmed");
      if (updateError) return NextResponse.json({ error: "Session end could not be recorded." }, { status: 503 });
      revalidatePath("/student/dashboard", "layout");
      revalidatePath("/institution/dashboard", "layout");
      revalidatePath("/counsellor/dashboard");
    }
  }
  return NextResponse.json({ received: true });
}
