"use client";

import { useState } from "react";
import Link from "next/link";
import { ActionForm } from "@/components/action-form";
import { LocalTime } from "@/components/interactive";
import { hourlySessionCount } from "@/lib/availability-dates";
import {
  blockUniversityCounsellingTimeAction,
  manageAction,
  removeUniversityCounsellingBlockAction,
  removeAvailabilitySlotAction,
  saveUniversityDailyCounsellingHoursAction,
  weeklyCampusVisitAvailabilityAction,
} from "@/app/actions";

const weekdays = [
  [7, "Sunday"], [1, "Monday"], [2, "Tuesday"], [3, "Wednesday"],
  [4, "Thursday"], [5, "Friday"], [6, "Saturday"],
] as const;

function DayAvailabilitySwitch({
  label,
  enabled,
  onChange,
}: {
  label: string;
  enabled: boolean;
  onChange: (enabled: boolean) => void;
}) {
  return (
    <div className="weekly-availability-day">
      <strong>{label}</strong>
      <button
        className="availability-switch"
        type="button"
        role="switch"
        aria-checked={enabled}
        aria-label={`${label} availability`}
        onClick={() => onChange(!enabled)}
      >
        <span className="availability-switch-knob" aria-hidden="true" />
        <span className="availability-switch-state">{enabled ? "ON" : "OFF"}</span>
      </button>
      <span className={`weekly-availability-status ${enabled ? "is-available" : "is-unavailable"}`}>
        {enabled ? "Available" : "Not available"}
      </span>
    </div>
  );
}

function WeekdayPicker() {
  const [selectedDays, setSelectedDays] = useState<number[]>([]);
  const everyDaySelected = selectedDays.length === weekdays.length;

  return (
    <fieldset className="availability-weekdays">
      <legend>Choose your available days</legend>
      <button
        className="availability-select-all"
        type="button"
        aria-pressed={everyDaySelected}
        onClick={() => setSelectedDays(everyDaySelected ? [] : weekdays.map(([day]) => day))}
      >
        {everyDaySelected ? "Clear selected days" : "Select all 7 days"}
      </button>
      <div className="availability-day-grid">
        {weekdays.map(([day, label]) => (
          <label className="availability-day" key={day}>
            <input
              type="checkbox"
              name="weekdays"
              value={day}
              checked={selectedDays.includes(day)}
              onChange={(event) => setSelectedDays((current) => event.target.checked
                ? [...current, day]
                : current.filter((selected) => selected !== day))}
            />
            <span>{label.slice(0, 3)}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function RepeatPeriod() {
  return (
    <label className="field">
      <span>Publish for</span>
      <select name="weeks" defaultValue="4">
        <option value="1">1 week</option>
        <option value="2">2 weeks</option>
        <option value="4">4 weeks</option>
        <option value="6">6 weeks</option>
        <option value="8">8 weeks</option>
      </select>
    </label>
  );
}

function toUtc(value: string) {
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date.toISOString() : "";
}

type ScheduleSlot = {
  id: string;
  starts_at: string;
  ends_at: string;
  status: string;
  capacity: number;
};

export function ScheduleForm({
  institutionId,
  publiclyBookable,
  availabilityPreview,
  minNoticeMinutes,
  maxAdvanceDays,
  counsellingTimezone,
  activeCounsellorCount,
  currentHours,
  availableWeekdays,
  blockedTimes,
  visitSlots,
}: {
  institutionId: string;
  publiclyBookable: boolean;
  availabilityPreview: { date: string; count: number | null }[];
  minNoticeMinutes: number;
  maxAdvanceDays: number;
  counsellingTimezone: string;
  activeCounsellorCount: number;
  currentHours: { starts_at: string; ends_at: string } | null;
  availableWeekdays: number[];
  blockedTimes: { starts_at: string; ends_at: string; reason: string; exceptionIds: string[] }[];
  visitSlots: ScheduleSlot[];
}) {
  const [visitStart, setVisitStart] = useState("");
  const [visitEnd, setVisitEnd] = useState("");
  const [enabledDays, setEnabledDays] = useState<number[]>(availableWeekdays);
  const [openingTime, setOpeningTime] = useState(currentHours?.starts_at || "09:00");
  const [closingTime, setClosingTime] = useState(currentHours?.ends_at || "17:00");
  const sessionsPerDay = hourlySessionCount(openingTime, closingTime);

  return (
    <div className="availability-manager">
      <div className="availability-select-intro">
        <h2>When can students meet your team?</h2>
        <p>Select your days, set opening hours, and publish. Students can then book a private video session directly with your university.</p>
        <Link className="button secondary" href={`/institution/dashboard/counselling-requests?institution=${institutionId}`}>View appointments and join calls</Link>
      </div>
      {!publiclyBookable && <p className="alert error" role="status">Your university listing is not currently open for student bookings. You can save hours, but the listing must be approved, published and have an active subscription before students can book.</p>}
      <section className="record">
        <h3>What students can book this week</h3>
        <p>This reflects your saved schedule, existing bookings, blocks and holidays.</p>
        <div className="counselling-days">{availabilityPreview.map(day => <div className="counselling-day" key={day.date}><strong>{new Intl.DateTimeFormat("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${day.date}T12:00:00Z`))}</strong><span>{day.count === null ? "Could not load" : `${day.count} open times`}</span></div>)}</div>
        <p className="form-note">Students must book at least {minNoticeMinutes} minutes ahead, up to {maxAdvanceDays} days in advance. To try a call today, publish hours with a full one-hour session still ahead. Join from appointments up to 15 minutes before the start.</p>
      </section>

      <details open className="availability-service-panel" id="weekly-counselling-schedule">
        <summary className="availability-service-option">
          <span className="availability-service-icon" aria-hidden="true">01</span>
          <span className="availability-service-copy">
            <strong>Online counselling</strong>
            <small>{availableWeekdays.length} of 7 days available · {activeCounsellorCount} active counsellor{activeCounsellorCount === 1 ? "" : "s"}</small>
          </span>
          <span className="availability-service-arrow" aria-hidden="true" />
        </summary>
        <div className="availability-service-content">
          <p className="eyebrow">ONLINE COUNSELLING</p>
          <h2>Set weekly counselling availability</h2>
          <p className="availability-service-description">Choose which days the university is available. The hours below apply to each day switched on.</p>
          <div className="inline-actions">
            <button type="button" className="button secondary" onClick={() => setEnabledDays([1, 2, 3, 4, 5])}>Monday–Friday</button>
            <button type="button" className="button secondary" onClick={() => setEnabledDays([0, 1, 2, 3, 4, 5, 6])}>Every day</button>
            <button type="button" className="button secondary" onClick={() => setEnabledDays([])}>Close all days</button>
          </div>
          <div className="weekly-availability-grid" aria-label="Weekly university availability">
            {weekdays.map(([day, label]) => (
              <DayAvailabilitySwitch
                key={day}
                label={label}
                enabled={enabledDays.includes(day === 7 ? 0 : day)}
                onChange={(enabled) => {
                  const selectedDay = day === 7 ? 0 : day;
                  setEnabledDays((current) => enabled
                    ? [...current, selectedDay]
                    : current.filter((value) => value !== selectedDay));
                }}
              />
            ))}
          </div>
          {activeCounsellorCount === 0 && <p className="form-note">No active counsellors yet. You can save the university&apos;s weekly hours now. Students can book directly with the university. Assign a counsellor only when needed. <Link className="text-link" href={`/institution/dashboard/counsellors?institution=${institutionId}`}>Manage counsellors</Link>.</p>}
          <ActionForm action={saveUniversityDailyCounsellingHoursAction} submit={enabledDays.length ? "Publish counselling availability" : "Save closed schedule"} submitDisabled={enabledDays.length > 0 && sessionsPerDay === 0}>
            <input type="hidden" name="institution_id" value={institutionId} />
            {enabledDays.map((day) => <input key={day} type="hidden" name="weekdays" value={day} />)}
            <div className="form-grid">
              <label className="field"><span>Opens at ({counsellingTimezone})</span><input type="time" name="starts_at" value={openingTime} onChange={event => setOpeningTime(event.target.value)} required={enabledDays.length > 0} /></label>
              <label className="field"><span>Closes at ({counsellingTimezone})</span><input type="time" name="ends_at" value={closingTime} onChange={event => setClosingTime(event.target.value)} required={enabledDays.length > 0} /></label>
            </div>
            <p className="availability-result" role="status">{enabledDays.length ? sessionsPerDay ? `${enabledDays.length} days per week · ${sessionsPerDay} one-hour times per day before existing bookings, holidays and notice rules. Save below to publish these changes.` : "Allow at least one full hour between opening and closing." : "Saving will close new bookings on every day. Existing appointments stay scheduled."}</p>
            <p className="form-note">These hours create one-hour appointment start times. Saving updates the selected days for every active counsellor; existing appointments and date-specific blocks remain unchanged.</p>
          </ActionForm>
          <details className="record availability-exception">
            <summary>Remove one date and time from availability</summary>
            <ActionForm action={blockUniversityCounsellingTimeAction} submit="Remove this time">
              <input type="hidden" name="institution_id" value={institutionId} />
              <div className="form-grid">
                <label className="field"><span>Start ({counsellingTimezone})</span><input name="starts_at" type="datetime-local" required /></label>
                <label className="field"><span>End ({counsellingTimezone})</span><input name="ends_at" type="datetime-local" required /></label>
                <label className="field"><span>Reason (optional)</span><input name="reason" maxLength={200} /></label>
              </div>
            </ActionForm>
          </details>
          {blockedTimes.length > 0 && (
            <section className="published-availability-group" aria-label="Blocked counselling times">
              <header className="published-group-heading">
                <div><h3>Removed times</h3><p>Restore a time to make it bookable again.</p></div>
                <span className="published-count">{blockedTimes.length}</span>
              </header>
              <ul className="published-slot-list">
                {blockedTimes.map((blocked) => (
                  <li className="published-slot" key={`${blocked.starts_at}-${blocked.ends_at}-${blocked.reason}`}>
                    <div className="published-slot-details">
                      <strong><LocalTime value={blocked.starts_at} /> to <LocalTime value={blocked.ends_at} /></strong>
                      <span>{blocked.reason || "University unavailable"}</span>
                    </div>
                    <ActionForm action={removeUniversityCounsellingBlockAction} submit="Restore time">
                      <input type="hidden" name="institution_id" value={institutionId} />
                      {blocked.exceptionIds.map((id) => <input key={id} type="hidden" name="exception_ids" value={id} />)}
                    </ActionForm>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      </details>

      <details className="availability-service-panel" id="weekly-campus-visit-schedule">
        <summary className="availability-service-option">
          <span className="availability-service-icon" aria-hidden="true">02</span>
          <span className="availability-service-copy">
            <strong>Campus visits</strong>
            <small>Set visiting days, hours and capacity - {visitSlots.length} published</small>
          </span>
          <span className="availability-service-arrow" aria-hidden="true" />
        </summary>
        <div className="availability-service-content">
          <p className="eyebrow">CAMPUS VISITS</p>
          <h2>Set weekly campus-visit hours</h2>
          <p className="availability-service-description">Choose the days visitors can come, your opening and closing time, and how many people you can host in each window.</p>
          <ActionForm action={weeklyCampusVisitAvailabilityAction} submit="Publish weekly visit hours">
            <input type="hidden" name="institution_id" value={institutionId} />
            <WeekdayPicker />
            <div className="form-grid">
              <label className="field"><span>Opens at (IST)</span><input type="time" name="opens_at" required /></label>
              <label className="field"><span>Closes at (IST)</span><input type="time" name="closes_at" required /></label>
              <label className="field"><span>Visitor capacity per day</span><input type="number" name="capacity" min="1" max="200" defaultValue="10" required /></label>
              <RepeatPeriod />
            </div>
            <p className="form-note">For example, Saturday and Sunday, 10:00 AM to 4:00 PM. Times are shown to students in India Standard Time.</p>
          </ActionForm>
          <details className="record availability-exception">
            <summary>Add a one-time campus-visit window</summary>
            <ActionForm action={manageAction} submit="Add one visit window">
              <input type="hidden" name="operation" value="slot" />
              <input type="hidden" name="institution_id" value={institutionId} />
              <input type="hidden" name="kind" value="visit" />
              <input type="hidden" name="starts_at" value={toUtc(visitStart)} />
              <input type="hidden" name="ends_at" value={toUtc(visitEnd)} />
              <div className="form-grid">
                <label className="field"><span>Opens at (your local time)</span><input type="datetime-local" value={visitStart} onChange={(event) => setVisitStart(event.target.value)} required /></label>
                <label className="field"><span>Closes at (your local time)</span><input type="datetime-local" value={visitEnd} onChange={(event) => setVisitEnd(event.target.value)} required /></label>
                <label className="field"><span>Visitor capacity</span><input type="number" name="capacity" min="1" max="200" defaultValue="10" required /></label>
              </div>
            </ActionForm>
          </details>
          <PublishedTimes slots={visitSlots} kind="visit" institutionId={institutionId} />
        </div>
      </details>
    </div>
  );
}

function PublishedTimes({
  slots,
  kind,
  institutionId,
}: {
  slots: ScheduleSlot[];
  kind: "counselling" | "visit";
  institutionId: string;
}) {
  return (
    <section className="published-availability-group" aria-label={`${kind === "visit" ? "Campus visit" : "Online counselling"} published times`}>
      <header className="published-group-heading">
        <div>
          <h3>Published times</h3>
          <p>{kind === "visit" ? "Student-facing campus visit windows" : "Student-facing 60-minute counselling times"}</p>
        </div>
        <span className="published-count">{slots.length} {slots.length === 1 ? "time" : "times"}</span>
      </header>
      {slots.length ? (
        <ul className="published-slot-list">
          {slots.map((slot) => (
            <li className="published-slot" key={slot.id}>
              <div className="published-slot-details">
                <strong><LocalTime value={slot.starts_at} />{kind === "visit" && <> <span aria-hidden="true">to</span> <LocalTime value={slot.ends_at} /></>}</strong>
                <span>{kind === "counselling" ? "60-minute online counselling appointment" : `${slot.capacity} visitor places`}</span>
              </div>
              <div className="published-slot-actions">
                <span className={`status ${slot.status}`}>{slot.status.replaceAll("_", " ")}</span>
                <ActionForm action={removeAvailabilitySlotAction} submit="Remove time">
                  <input type="hidden" name="institution_id" value={institutionId} />
                  <input type="hidden" name="id" value={slot.id} />
                  <input type="hidden" name="kind" value={kind} />
                </ActionForm>
                {slot.status === "open" && (
                  <ActionForm action={manageAction} submit="Close time">
                    <input type="hidden" name="operation" value="close_slot" />
                    <input type="hidden" name="institution_id" value={institutionId} />
                    <input type="hidden" name="id" value={slot.id} />
                    <input type="hidden" name="kind" value={kind} />
                  </ActionForm>
                )}
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p className="published-empty">No times published yet. Set weekly hours above to make availability visible to students.</p>
      )}
    </section>
  );
}
