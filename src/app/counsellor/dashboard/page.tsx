import "@/app/dashboard.css";
import { SessionStatusRefresh } from "@/components/session-status-refresh";
import { uuid } from "@/lib/validation";
import { requireUser } from "@/lib/auth";
import { isMissingHostSessionSchema } from "@/lib/scheduling-schema";
import { CounsellingSetupNotice } from "@/components/counselling-setup-notice";
import { saveCounsellorHoursAction, saveCounsellorExceptionAction } from "@/app/actions";
import { ActionForm } from "@/components/action-form";
import { CounsellorBreakToggle } from "@/components/counsellor-break-toggle";
import { Empty, PageTitle } from "@/components/ui";

export const dynamic = "force-dynamic";

const days = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const dateTime = (value: string, timezone: string) => new Intl.DateTimeFormat("en-IN", {
  dateStyle: "medium", timeStyle: "short", timeZone: timezone,
}).format(new Date(value));

export default async function CounsellorDashboard({ searchParams }: { searchParams: Promise<{ appointment?: string }> }) {
  const { supabase, user, profile } = await requireUser(["institution_staff"]);
  const { data: counsellor, error } = await supabase
    .from("counsellors")
    .select("id,institution_id,full_name,photo_url,department,specialization,status")
    .eq("user_id", user.id)
    .maybeSingle();
  if (error) throw new Error("Your counselling workspace could not be loaded.");
  if (!counsellor) return <main className="container"><Empty title="Counsellor profile not found">Ask your university administrator to resend or review your counsellor invitation.</Empty></main>;

  const focus = (await searchParams).appointment;
  let appointmentQuery = supabase.from("counselling_appointments").select("id,student_id,starts_at,ends_at,status,student_notes,meeting_started_at,live_ends_at,student_attended,counsellor_attended").eq("counsellor_id", counsellor.id);
  if (uuid.safeParse(focus).success) appointmentQuery = appointmentQuery.eq("id", focus!);
  const [{ data: appointments, error: appointmentError }, { data: hours, error: hoursError }, { data: university }] = await Promise.all([
    appointmentQuery.order("starts_at", { ascending: true }).limit(100),
    supabase.from("counsellor_working_hours").select("weekday,starts_at,ends_at,break_starts_at,break_ends_at,timezone").eq("counsellor_id", counsellor.id).order("weekday"),
    supabase.from("institutions").select("name,slug,counselling_timezone").eq("id", counsellor.institution_id).maybeSingle(),
  ]);
  if (isMissingHostSessionSchema(appointmentError)) {
    console.error("Apply migration 042_host_started_counselling.sql to enable host-started sessions.");
    return <CounsellingSetupNotice />;
  }
  if (appointmentError || hoursError) throw new Error("Your counselling workspace could not be loaded.");
  const studentIds = [...new Set((appointments || []).map((appointment) => appointment.student_id))];
  const { data: students } = studentIds.length
    ? await supabase.from("profiles").select("id,full_name,phone").in("id", studentIds)
    : { data: [] };
  const names = new Map((students || []).map((student) => [student.id, student]));
  const timezone = hours?.[0]?.timezone || university?.counselling_timezone || "Asia/Kolkata";
  const now = Date.now();
  const upcoming = (appointments || []).filter((appointment) => appointment.status === "confirmed" && (!appointment.live_ends_at || new Date(appointment.live_ends_at).getTime() + 15 * 60_000 > now));
  const past = (appointments || []).filter((appointment) => appointment.status !== "confirmed" || (appointment.live_ends_at && new Date(appointment.live_ends_at).getTime() + 15 * 60_000 <= now));

  return (
    <main className="container dashboard-main counsellor-modern">
      <SessionStatusRefresh />
      <PageTitle eyebrow={university?.name || "UNIVERSITY COUNSELLOR"} title={`Welcome, ${profile.full_name || counsellor.full_name}`}>
        <p>{counsellor.department || "Counselling team"}{counsellor.specialization ? ` · ${counsellor.specialization}` : ""}</p>
      </PageTitle>
      <section className="counsellor-summary"><div><strong>{upcoming.length}</strong><span>Appointments ready to manage</span></div><a className="button secondary" href="#counsellor-availability">Manage my availability</a></section>
      <h2>Upcoming appointments</h2>
      {upcoming.length ? upcoming.map((appointment) => {
        const student = names.get(appointment.student_id);
        return (
          <article className="record" key={appointment.id} id={`appointment-${appointment.id}`}>
            <div className="record-top"><h3>{student?.full_name || "Student"}</h3><span className="status confirmed">confirmed</span></div>
            <p>{dateTime(appointment.starts_at, timezone)} ({timezone}) · 60 minutes</p>
            {student?.phone && <p>Student phone: {student.phone}</p>}
            {appointment.student_notes && <p>Student notes: {appointment.student_notes}</p>}
            <a className="button" href={`/counselling/join/${appointment.id}`}>{appointment.live_ends_at ? "Return to live session" : "Start video session"}</a>
          </article>
        );
      }) : <Empty title="No upcoming appointments">New confirmed bookings will appear here.</Empty>}
      <details className="record" open={!!focus && past.some(appointment => appointment.id === focus)}><summary>Past and cancelled sessions ({past.length})</summary>
      {past.length ? past.map((appointment) => (
        <article className="record" key={appointment.id} id={`appointment-${appointment.id}`}>
          <div className="record-top"><h3>{names.get(appointment.student_id)?.full_name || "Student"}</h3><span className={`status ${appointment.status}`}>{appointment.status}</span></div>
          <p>{dateTime(appointment.starts_at, timezone)} · {appointment.student_attended ? "Student attended" : "Student attendance not recorded"} · {appointment.counsellor_attended ? "Counsellor attended" : "Counsellor attendance not recorded"}</p>
        </article>
      )) : <p>No past sessions yet.</p>}
      </details>
      <details className="record" id="counsellor-availability"><summary>Manage availability and time off</summary>
      <section className="record">
        <h2>My availability</h2>
        <p>Set one-hour counselling times in your university’s timezone. You can set a lunch or break interval for each day.</p>
        {days.map((day, weekday) => {
          const existing = hours?.find((entry) => entry.weekday === weekday);
          return (
            <details className="record" key={weekday}>
              <summary>{day}{existing ? ` · ${String(existing.starts_at).slice(0, 5)}–${String(existing.ends_at).slice(0, 5)}` : " · Not available"}</summary>
              <ActionForm action={saveCounsellorHoursAction} submit={`Save ${day}`}>
                <input type="hidden" name="counsellor_id" value={counsellor.id} />
                <input type="hidden" name="weekday" value={weekday} />
                <input type="hidden" name="timezone" value={existing?.timezone || timezone} />
                <div className="form-grid">
                  <label className="field"><span>Start</span><input name="starts_at" type="time" defaultValue={existing?.starts_at?.slice(0, 5)} required /></label>
                  <label className="field"><span>End</span><input name="ends_at" type="time" defaultValue={existing?.ends_at?.slice(0, 5)} required /></label>
                </div>
                <div className="form-stack" style={{ marginTop: 12 }}>
                  <CounsellorBreakToggle
                    startsAt={existing?.break_starts_at?.slice(0, 5) || ""}
                    endsAt={existing?.break_ends_at?.slice(0, 5) || ""}
                  />
                </div>
              </ActionForm>
            </details>
          );
        })}
      </section>
      <details className="record"><summary>Block a date or time</summary>
        <ActionForm action={saveCounsellorExceptionAction} submit="Save unavailable time">
          <input type="hidden" name="counsellor_id" value={counsellor.id} />
          <input type="hidden" name="timezone" value={timezone} />
          <div className="form-grid"><label className="field"><span>Starts at ({timezone})</span><input name="starts_at" type="datetime-local" required /></label><label className="field"><span>Ends at ({timezone})</span><input name="ends_at" type="datetime-local" required /></label><label className="field"><span>Reason</span><input name="reason" maxLength={200} /></label></div>
        </ActionForm>
      </details>
      </details>
    </main>
  );
}
