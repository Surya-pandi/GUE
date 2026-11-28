import { counsellingSessionState } from "@/lib/video-session-access";
import Link from "next/link";
import { isMissingHostSessionSchema } from "@/lib/scheduling-schema";
import { CounsellingSetupNotice } from "@/components/counselling-setup-notice";
import { CounsellingLobby } from "@/components/counselling-lobby";
import { StartCounsellingSession } from "@/components/start-counselling-session";
import { notFound, redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { VideoCounsellingRoom } from "@/components/video-counselling-room";

export const dynamic = "force-dynamic";

export default async function JoinCounsellingPage({ params }: { params: Promise<{ id: string }> }) {
  const { supabase, user } = await requireUser(["student", "institution_staff", "institution_owner", "super_admin"]);
  const { id } = await params;
  const { data: appointment, error: appointmentError } = await supabase.from("counselling_appointments")
    .select("id,counsellor_id,student_id,starts_at,ends_at,status,institution_id,meeting_started_at,meeting_ended_at,live_ends_at")
    .eq("id", id).maybeSingle();
  if (isMissingHostSessionSchema(appointmentError)) {
    console.error("Apply migration 042_host_started_counselling.sql to enable host-started sessions.");
    return <CounsellingSetupNotice />;
  }
  if (!appointment) notFound();
  const { data: canHost } = await supabase.rpc("can_host_video_counselling", { appointment: id });
  const isStudent = appointment.student_id === user.id;
  if (!isStudent && !canHost) redirect("/dashboard");
  const { data: university } = await supabase.from("institutions").select("name,slug,counselling_timezone").eq("id", appointment.institution_id).maybeSingle();
  const newSessionHref = university?.slug ? `/universities/${university.slug}/availability?kind=counselling` : "/universities";
  if (counsellingSessionState(appointment) === "closed") {
    return <main className="container page-content"><section className="form-card"><h1>This session is closed</h1><p>This appointment cannot be restarted. The student must request a new video session to meet again.</p>{isStudent && <Link className="button" href={newSessionHref}>Request a new video session</Link>}<Link className="text-link" href={isStudent ? "/student/dashboard/counselling" : "/dashboard"}>Back to dashboard</Link></section></main>;
  }
  const timezone = university?.counselling_timezone || "Asia/Kolkata";
  const role = isStudent ? "student" : "counsellor";
  const now = Date.now();
  const closesAt = appointment.live_ends_at ? new Date(appointment.live_ends_at).getTime() : Infinity;
  if (!appointment.live_ends_at) {
    return <main className="container page-content"><section className="form-card wide"><h1>Ready to start your session?</h1><p>Scheduled time: {new Intl.DateTimeFormat("en-IN", { dateStyle: "full", timeStyle: "short", timeZone: timezone }).format(new Date(appointment.starts_at))} {timezone}</p><StartCounsellingSession appointmentId={appointment.id} isStudent={isStudent} /><CounsellingLobby /><Link className="text-link" href={isStudent ? "/student/dashboard/counselling" : "/dashboard"}>Back to dashboard</Link></section></main>;
  }
  if (now >= closesAt) return <main className="container page-content"><section className="form-card"><h1>Joining window ended</h1><p>Contact the university if you need to arrange another counselling session.</p></section></main>;
  return <main className="container page-content"><VideoCounsellingRoom appointmentId={appointment.id} role={role} newSessionHref={newSessionHref} /></main>;
}
