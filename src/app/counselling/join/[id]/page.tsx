import Link from "next/link";
import { CounsellingLobby } from "@/components/counselling-lobby";
import { notFound, redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { VideoCounsellingRoom } from "@/components/video-counselling-room";

export const dynamic = "force-dynamic";

export default async function JoinCounsellingPage({ params }: { params: Promise<{ id: string }> }) {
  const { supabase, user } = await requireUser(["student", "institution_staff", "institution_owner", "super_admin"]);
  const { id } = await params;
  const { data: appointment } = await supabase.from("counselling_appointments")
    .select("id,counsellor_id,student_id,starts_at,ends_at,status,institution_id")
    .eq("id", id).maybeSingle();
  if (!appointment) notFound();
  const { data: canHost } = await supabase.rpc("can_host_video_counselling", { appointment: id });
  const isStudent = appointment.student_id === user.id;
  if (!isStudent && !canHost) redirect("/dashboard");
  if (appointment.status !== "confirmed") redirect(isStudent ? "/student/dashboard/counselling" : "/dashboard");
  const { data: university } = await supabase.from("institutions").select("name,counselling_timezone").eq("id", appointment.institution_id).maybeSingle();
  const timezone = university?.counselling_timezone || "Asia/Kolkata";
  const role = isStudent ? "student" : "counsellor";
  const now = Date.now();
  const opensAt = new Date(appointment.starts_at).getTime() - 15 * 60_000;
  const closesAt = new Date(appointment.ends_at).getTime() + 15 * 60_000;
  if (now < opensAt) {
    return <main className="container page-content"><section className="form-card"><h1>Your private room opens soon</h1><p>You can join 15 minutes before your scheduled counselling session.</p><p>Appointment time: {new Intl.DateTimeFormat("en-IN", { dateStyle: "full", timeStyle: "short", timeZone: timezone }).format(new Date(appointment.starts_at))} {timezone}</p><CounsellingLobby opensAt={opensAt} /><Link className="text-link" href={isStudent ? "/student/dashboard/counselling" : "/dashboard"}>Back to dashboard</Link></section></main>;
  }
  if (now >= closesAt) return <main className="container page-content"><section className="form-card"><h1>Joining window ended</h1><p>Contact the university if you need to arrange another counselling session.</p></section></main>;
  return <main className="container page-content"><VideoCounsellingRoom appointmentId={appointment.id} role={role} /></main>;
}
