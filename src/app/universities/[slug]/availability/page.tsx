import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { institution, Params, scalar } from "@/lib/data";
import { Field } from "@/components/ui";
import { ActionForm } from "@/components/action-form";
import { requestCampusVisitAction, requestCounsellingAction } from "@/app/actions";

export const metadata = { title: "Check university availability" };
type Availability = { id: string; starts_at: string; ends_at: string; remaining: number };

function todayInIndia() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
}
function dateInIndia(value: string) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date(value));
}
function dateLabelInIndia(value: string) {
  return new Intl.DateTimeFormat("en-IN", { dateStyle: "long", timeZone: "Asia/Kolkata" })
    .format(new Date(`${value}T12:00:00+05:30`));
}
function timeInIndia(value: string, showDate = true) {
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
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

  const query = await searchParams;
  const kind = scalar(query, "kind") === "visit" ? "visit" : "counselling";
  const date = scalar(query, "date");
  let times: Availability[] = [];
  let unavailable = false;
  let nextCounsellingDate: string | null = null;

  if (date && /^\d{4}-\d{2}-\d{2}$/.test(date)) {
    const { data, error } = await supabase.rpc(
      kind === "visit" ? "available_campus_visit_slots" : "available_counselling_slots",
      { institution: university.id, requested_date: date },
    );
    if (error) {
      console.error("Availability lookup failed:", error.code, error.message);
      unavailable = true;
    } else {
      times = (data || []) as Availability[];
    }
  }

  if (date && kind === "counselling" && !unavailable && times.length === 0) {
    const { data: publishedSlots, error } = await supabase
      .from("counselling_slots")
      .select("starts_at,ends_at")
      .eq("institution_id", university.id)
      .eq("status", "open")
      .gt("starts_at", new Date().toISOString())
      .order("starts_at")
      .limit(60);
    if (!error) {
      const nextSlot = (publishedSlots || []).find((slot) =>
        new Date(slot.ends_at).getTime() - new Date(slot.starts_at).getTime() === 60 * 60 * 1000,
      );
      if (nextSlot) nextCounsellingDate = dateInIndia(nextSlot.starts_at);
    }
  }

  const counsellingHref = `?kind=counselling${date ? `&date=${date}` : ""}`;
  const visitHref = `?kind=visit${date ? `&date=${date}` : ""}`;

  return (
    <main className="container page-content">
      <section className="form-card wide availability-checker">
        <p className="eyebrow">{university.name}</p>
        <h1>{kind === "visit" ? "Schedule a campus visit" : "Schedule online counselling"}</h1>
        <p>Choose a service and date. We’ll show the university’s published appointment times in India Standard Time.</p>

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
          <Field label="Select a date (IST)" name="date" type="date" min={todayInIndia()} defaultValue={date} required />
          <button className="button">Check {kind === "visit" ? "campus visit" : "counselling"} times</button>
        </form>

        {date && (unavailable ? (
          <div className="availability-result unavailable" role="status">
            <strong>We couldn’t check the schedule right now.</strong>
            <p>Please try again shortly. If this continues, contact the university.</p>
          </div>
        ) : times.length ? (
          <div className="availability-results" aria-live="polite">
            <div className="record-top"><h2>{times.length} {kind === "visit" ? "visit" : "counselling"} {times.length === 1 ? "time" : "times"} available</h2><span className="pill">{date} · IST</span></div>
            <ul className="availability-time-list">
              {times.map((time) => (
                <li className={kind === "visit" ? "availability-visit-result" : "availability-counselling-result"} key={time.id}>
                  <div className="availability-time-info">
                    <span>{timeInIndia(time.starts_at)}{kind === "counselling" ? " - 60 minutes" : ` to ${timeInIndia(time.ends_at, false)}`}</span>
                    {kind === "visit" && <strong>{time.remaining} {time.remaining === 1 ? "place" : "places"} left</strong>}
                  </div>
                  {kind === "visit" && (
                    <ActionForm action={requestCampusVisitAction} submit="Request this visit" className="visit-request-form">
                      <input type="hidden" name="institution_id" value={university.id} />
                      <input type="hidden" name="requested_starts_at" value={time.starts_at} />
                      <label className="field">
                        <span>Visitors</span>
                        <input type="number" name="visitors" min="1" max={Math.min(10, time.remaining)} defaultValue="1" required />
                      </label>
                    </ActionForm>
                  )}
                  {kind === "counselling" && (
                    <ActionForm action={requestCounsellingAction} submit="Request appointment" className="counselling-request-form">
                      <input type="hidden" name="institution_id" value={university.id} />
                      <input type="hidden" name="requested_starts_at" value={time.starts_at} />
                      <label className="field">
                        <span>What would you like to discuss? (optional)</span>
                        <textarea name="notes" maxLength={2000} rows={2} />
                      </label>
                    </ActionForm>
                  )}
                </li>
              ))}
            </ul>
            <p className="form-note">
              {kind === "visit"
                ? "Request a visit from an open time. The university must confirm it; confirmation emails go to both you and the university."
                : "Request a 60-minute online counselling appointment. The university will confirm the time or choose another published time, and both of you will receive updates."}
            </p>
          </div>
        ) : (
          <div className="availability-result empty-result" role="status">
            <strong>No {kind === "visit" ? "campus visit" : "counselling"} times are open for this date.</strong>
            <p>
              The university may not have published a schedule for this date, all matching times may have passed or filled, or its listing may not currently be active. Counselling availability includes future 60-minute appointments only.
            </p>
            <p>Choose another date above, or contact {university.name} to ask about its schedule.</p>
            {kind === "counselling" && nextCounsellingDate && nextCounsellingDate !== date && (
              <p className="availability-next-date">
                Next published counselling date: {dateLabelInIndia(nextCounsellingDate)}. <Link href={`?kind=counselling&date=${nextCounsellingDate}`}>Check this date</Link>
              </p>
            )}
            {kind === "counselling" && nextCounsellingDate === date && (
              <div className="availability-next-date">
                <p>The university has published a counselling time on this date, but it is currently reserved by a pending or confirmed request. If you already requested it, check its status in your dashboard.</p>
                <Link href="/student/dashboard/counselling">View my counselling requests</Link>
              </div>
            )}
          </div>
        ))}
        <Link className="text-link" href={`/universities/${university.slug}`}>Back to {university.name}</Link>
      </section>
    </main>
  );
}
