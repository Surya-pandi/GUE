import Link from "next/link";
import { CounsellingBookingPicker } from "@/components/counselling-booking-picker";
import { addCalendarDays, validCalendarDate } from "@/lib/availability-dates";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { institution, Params, scalar } from "@/lib/data";
import { Field } from "@/components/ui";
import { ActionForm } from "@/components/action-form";
import { requestCampusVisitAction } from "@/app/actions";

export const metadata = { title: "Check university availability" };
type Availability = { id: string; starts_at: string; ends_at: string; remaining: number };

function todayInTimezone(timezone: string) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: timezone }).format(new Date());
}
function formatTime(value: string, timezone: string, showDate = true) {
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: timezone,
    ...(showDate ? { weekday: "short", day: "numeric", month: "short" } : {}),
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(value));
}

export default async function AvailabilityPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<Params>;
}) {
  const { supabase } = await requireUser(["student"]);
  const university = await institution((await params).slug);
  if (!university) notFound();
  const counsellingTimezone = (university as typeof university & { counselling_timezone?: string }).counselling_timezone || "Asia/Kolkata";

  const query = await searchParams;
  const kind = scalar(query, "kind") === "visit" ? "visit" : "counselling";
  const today = todayInTimezone(kind === "counselling" ? counsellingTimezone : "Asia/Kolkata");
  const requestedDate = scalar(query, "date");
  const lastBrowseDate = addCalendarDays(today, 730);
  const date = validCalendarDate(requestedDate) && requestedDate >= today && requestedDate <= lastBrowseDate ? requestedDate : today;
  const rescheduleId = scalar(query, "reschedule");
  const days = kind === "counselling" ? await Promise.all(Array.from({ length: 7 }, async (_, index) => {
    const day = addCalendarDays(date, index);
    const { data, error } = await supabase.rpc("counselling_available_times", { institution: university.id, requested_date: day });
    if (error) console.error("Counselling availability lookup failed:", error.code);
    return { date: day, failed: !!error, times: (error ? [] : data || []).map((slot: { starts_at: string }) => slot.starts_at) as string[] };
  })) : [];
  const weekHref = (offset: number) => `?${new URLSearchParams({ kind: "counselling", date: addCalendarDays(date, offset), ...(rescheduleId ? { reschedule: rescheduleId } : {}) })}`;
  let times: Availability[] = [];
  let unavailable = false;

  if (kind === "visit") {
    const { data, error } = await supabase.rpc(
      "available_campus_visit_slots",
      { institution: university.id, requested_date: date },
    );
    if (error) {
      console.error("Availability lookup failed:", error.code, error.message);
      unavailable = true;
    } else {
      times = (data || []) as Availability[];
    }
  }

  const counsellingHref = `?${new URLSearchParams({ kind: "counselling", date, ...(kind === "counselling" && rescheduleId ? { reschedule: rescheduleId } : {}) })}`;
  const visitHref = `?kind=visit${date ? `&date=${date}` : ""}`;

  return (
    <main className="container page-content">
      <section className="form-card wide availability-checker">
        <p className="eyebrow">{university.name}</p>
        <h1>{kind === "visit" ? "Schedule a campus visit" : rescheduleId ? "Reschedule your video session" : "Schedule online counselling"}</h1>
        {kind === "counselling" && <p>Choose an available day and time, then confirm your private video appointment. <Link className="text-link" href="/student/dashboard/counselling">My appointments</Link></p>}
        <p>Choose a service and date. We’ll show each service in the university’s local time.</p>

        <div className="availability-choice-grid" aria-label="Choose an availability type">
          <Link className={`availability-choice ${kind === "counselling" ? "selected" : ""}`} href={counsellingHref} aria-current={kind === "counselling" ? "page" : undefined}>
            <span className="eyebrow">ONLINE COUNSELLING</span>
            <strong>Check online counselling times</strong>
            <span>One-to-one online sessions, 60 minutes each.</span>
          </Link>
          <Link className={`availability-choice ${kind === "visit" ? "selected" : ""}`} href={visitHref} aria-current={kind === "visit" ? "page" : undefined}>
            <span className="eyebrow">CAMPUS VISIT</span>
            <strong>Check visit times</strong>
            <span>See open visit windows and remaining visitor places.</span>
          </Link>
        </div>

        <form method="get" className="availability-date-form">
          <input type="hidden" name="kind" value={kind} />
          {rescheduleId && <input type="hidden" name="reschedule" value={rescheduleId} />}
          <Field label={`Select a date (${kind === "counselling" ? counsellingTimezone : "Asia/Kolkata"})`} name="date" type="date" min={todayInTimezone(kind === "counselling" ? counsellingTimezone : "Asia/Kolkata")} defaultValue={date} required />
          <button className="button">{kind === "visit" ? "Check visit times" : "Show week from this date"}</button>
        </form>

        {kind === "counselling" ? <>
          <CounsellingBookingPicker key={`${date}-${days.map(day => day.times.join()).join()}`} days={days} institutionId={university.id} timezone={counsellingTimezone} rescheduleId={rescheduleId} />
          <nav className="inline-actions counselling-week-nav" aria-label="Browse appointment weeks">
            {date > today && <Link className="button secondary" href={weekHref(-7)}>Previous week</Link>}
            {addCalendarDays(date, 7) <= lastBrowseDate && <Link className="button secondary" href={weekHref(7)}>Next week</Link>}
          </nav>
        </> : date && (unavailable ? (
          <div className="availability-result unavailable" role="status">
            <strong>We couldn’t check the schedule right now.</strong>
            <p>Please try again shortly. If this continues, contact the university.</p>
          </div>
        ) : times.length ? (
          <div className="availability-results" aria-live="polite">
            <div className="record-top"><h2>{times.length} visit times available</h2><span className="pill">{date} · Asia/Kolkata</span></div>
            <ul className="availability-time-list">
              {times.map(time => <li className="availability-visit-result" key={time.id}>
                <div className="availability-time-info"><span>{formatTime(time.starts_at, "Asia/Kolkata")} to {formatTime(time.ends_at, "Asia/Kolkata", false)}</span><strong>{time.remaining} places left</strong></div>
                <ActionForm action={requestCampusVisitAction} submit="Request this visit" className="visit-request-form">
                  <input type="hidden" name="institution_id" value={university.id} />
                  <input type="hidden" name="requested_starts_at" value={time.starts_at} />
                  {rescheduleId && <input type="hidden" name="reschedule_id" value={rescheduleId} />}
                  <label className="field"><span>Visitors</span><input type="number" name="visitors" min="1" max={Math.min(10, time.remaining)} defaultValue="1" required /></label>
                </ActionForm>
              </li>)}
            </ul>
            <p className="form-note">
              {kind === "visit"
                ? "Request a visit from an open time. The university must confirm it; confirmation emails go to both you and the university."
                : "Confirm a 60-minute video session. The university will host your session and can assign a counsellor if needed. Your private joining link will appear in your dashboard."}
            </p>
          </div>
        ) : (
          <div className="availability-result empty-result" role="status">
          <strong>{kind === "visit" ? "No campus visit times are open for this date." : "No counselling slots are available on this date. Please select another date."}</strong>
            <p>
              The university may not have published a schedule for this date, all matching times may have passed or filled, or its listing may not currently be active. Counselling availability includes future 60-minute appointments only.
            </p>
            <p>Choose another date above, or contact {university.name} to ask about its schedule.</p>
          </div>
        ))}
        <Link className="text-link" href={`/universities/${university.slug}`}>Back to {university.name}</Link>
      </section>
    </main>
  );
}
