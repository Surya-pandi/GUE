import { RoomServiceClient } from "livekit-server-sdk";
import { NextResponse } from "next/server";
import { session } from "@/lib/auth";
import { serviceDb } from "@/lib/supabase/admin";
import { revalidatePath } from "next/cache";

export const runtime = "nodejs";

export async function POST(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const current = await session();
  if (!current) return NextResponse.json({ error: "Sign in to end this session." }, { status: 401 });
  const { id } = await params;
  const { data: appointment } = await current.supabase.from("counselling_appointments")
    .select("id,institution_id,room_name,counsellor_id,meeting_started_at,student_attended,counsellor_attended,status")
    .eq("id", id).maybeSingle();
  if (!appointment) return NextResponse.json({ error: "Appointment not found." }, { status: 404 });
  const { data: canHost } = await current.supabase.rpc("can_host_video_counselling", { appointment: id });
  if (!canHost) return NextResponse.json({ error: "Only the session host can end the meeting for everyone." }, { status: 403 });
  if (!["confirmed", "completed"].includes(appointment.status) || !appointment.meeting_started_at) return NextResponse.json({ error: "This session is not active." }, { status: 409 });
  const livekitUrl = process.env.LIVEKIT_URL;
  const apiKey = process.env.LIVEKIT_API_KEY;
  const apiSecret = process.env.LIVEKIT_API_SECRET;
  if (!livekitUrl || !apiKey || !apiSecret) return NextResponse.json({ error: "Video service is not configured." }, { status: 503 });
  try {
    // Close application access before deleting the room. Cleanup can be retried
    // without ever reopening the completed appointment.
    const admin = serviceDb();
    const { error } = await admin.from("counselling_appointments").update({
      meeting_ended_at: new Date().toISOString(),
      status: "completed",
      updated_at: new Date().toISOString(),
    }).eq("id", appointment.id).eq("status", "confirmed");
    if (error) throw error;
    const rooms = new RoomServiceClient(livekitUrl, apiKey, apiSecret);
    try { await rooms.deleteRoom(appointment.room_name); }
    catch (error) {
      if (!(error && typeof error === "object" && "code" in error && error.code === "not_found")) throw error;
    }
    revalidatePath("/student/dashboard", "layout");
    revalidatePath("/institution/dashboard", "layout");
    revalidatePath("/counsellor/dashboard");
    return NextResponse.json({ ended: true });
  } catch {
    return NextResponse.json({ error: "The LiveKit room could not be ended. Please retry." }, { status: 503 });
  }
}
