"use client";

import { useState } from "react";
import { ActionForm } from "@/components/action-form";
import { LocalTime } from "@/components/interactive";
import {
  manageAction,
  removeAvailabilitySlotAction,
  weeklyCampusVisitAvailabilityAction,
  weeklyCounsellingAvailabilityAction,
} from "@/app/actions";

const weekdays = [
  [7, "Sunday"], [1, "Monday"], [2, "Tuesday"], [3, "Wednesday"],
  [4, "Thursday"], [5, "Friday"], [6, "Saturday"],
] as const;

function WeekdayPicker() {
  return (
    <fieldset className="availability-weekdays">
      <legend>Choose your available days</legend>
      <div className="availability-day-grid">
        {weekdays.map(([day, label]) => (
          <label className="availability-day" key={day}>
            <input type="checkbox" name="weekdays" value={day} />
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

function oneHourLater(value: string) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "";
  date.setMinutes(date.getMinutes() + 60);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000)
    .toISOString()
    .slice(0, 16);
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
  counsellingSlots,
  visitSlots,
}: {
  institutionId: string;
  counsellingSlots: ScheduleSlot[];
  visitSlots: ScheduleSlot[];
}) {
  const [counsellingStart, setCounsellingStart] = useState("");
  const [counsellingEnd, setCounsellingEnd] = useState("");
  const [visitStart, setVisitStart] = useState("");
  const [visitEnd, setVisitEnd] = useState("");

  return (
    <div className="availability-manager">
      <div className="availability-select-intro">
        <h2>Choose an availability schedule</h2>
        <p>Open a service to set its hours and review the times students can see.</p>
      </div>

      <details className="availability-service-panel" id="weekly-counselling-schedule">
        <summary className="availability-service-option">
          <span className="availability-service-icon" aria-hidden="true">01</span>
          <span className="availability-service-copy">
            <strong>Online counselling</strong>
            <small>Set weekly counselling days and hours - {counsellingSlots.length} published</small>
          </span>
          <span className="availability-service-arrow" aria-hidden="true" />
        </summary>
        <div className="availability-service-content">
          <p className="eyebrow">ONLINE COUNSELLING</p>
          <h2>Set weekly counselling hours</h2>
          <p className="availability-service-description">Choose the days your team is available and the hours students can book. The system creates 60-minute appointment times.</p>
          <ActionForm action={weeklyCounsellingAvailabilityAction} submit="Publish weekly counselling hours">
            <input type="hidden" name="institution_id" value={institutionId} />
            <WeekdayPicker />
            <div className="form-grid">
              <label className="field"><span>Opens at (IST)</span><input type="time" name="start_time" required /></label>
              <label className="field"><span>Closes at (IST)</span><input type="time" name="end_time" required /></label>
              <RepeatPeriod />
            </div>
            <p className="form-note">For example, Monday to Friday, 9:00 AM to 5:00 PM. Existing times are kept; duplicate times are skipped.</p>
          </ActionForm>
          <details className="record availability-exception">
            <summary>Add a one-time counselling exception</summary>
            <ActionForm action={manageAction} submit="Add one counselling time">
              <input type="hidden" name="operation" value="slot" />
              <input type="hidden" name="institution_id" value={institutionId} />
              <input type="hidden" name="kind" value="counselling" />
              <input type="hidden" name="starts_at" value={toUtc(counsellingStart)} />
              <input type="hidden" name="ends_at" value={toUtc(counsellingEnd)} />
              <div className="form-grid">
                <label className="field"><span>Starts at (your local time)</span><input type="datetime-local" value={counsellingStart} onChange={(event) => { setCounsellingStart(event.target.value); setCounsellingEnd(oneHourLater(event.target.value)); }} required /></label>
                <label className="field"><span>Ends at (one hour later)</span><input type="datetime-local" value={counsellingEnd} readOnly required /></label>
              </div>
            </ActionForm>
          </details>
          <PublishedTimes slots={counsellingSlots} kind="counselling" institutionId={institutionId} />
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
