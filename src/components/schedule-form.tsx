"use client";
import { useState } from "react";
import { ActionForm } from "@/components/action-form";
import {
  manageAction,
  weeklyCounsellingAvailabilityAction,
} from "@/app/actions";
export function ScheduleForm({ institutionId }: { institutionId: string }) {
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [kind, setKind] = useState("counselling");
  const utc = (value: string) => {
    const d = new Date(value);
    return Number.isFinite(d.getTime()) ? d.toISOString() : "";
  };
  return (
    <div className="form-card wide">
      <h3>Make time for a new conversation.</h3>
      <p>
        Choose a date and time in your local time zone. Counselling sessions are
        assigned to you.
      </p>
      <ActionForm action={manageAction} submit="Add availability">
        <input type="hidden" name="operation" value="slot" />
        <input type="hidden" name="institution_id" value={institutionId} />
        <input type="hidden" name="starts_at" value={utc(start)} />
        <input type="hidden" name="ends_at" value={utc(end)} />
        <label className="field">
          <span>Booking type</span>
          <select
            name="kind"
            value={kind}
            onChange={(e) => setKind(e.target.value)}
          >
            <option value="counselling">Online counselling</option>
            <option value="visit">Campus visit</option>
          </select>
        </label>
        <div className="form-grid">
          <label className="field">
            <span>Starts at</span>
            <input
              type="datetime-local"
              value={start}
              onChange={(e) => setStart(e.target.value)}
              required
            />
          </label>
          <label className="field">
            <span>Ends at</span>
            <input
              type="datetime-local"
              value={end}
              onChange={(e) => setEnd(e.target.value)}
              required
            />
          </label>
          {kind === "visit" && (
            <label className="field">
              <span>Maximum visitors</span>
              <input
                type="number"
                name="capacity"
                min={1}
                max={200}
                defaultValue={10}
                required
              />
            </label>
          )}
        </div>
        <p className="form-note">
          To make an exception for a particular date, close that slot below.
          Closing a slot does not cancel existing bookings.
        </p>
      </ActionForm>
      <div className="record" style={{ marginTop: 20 }}>
        <h3>Set weekly online counselling hours</h3>
        <p>
          Choose the days and hours your team is available. We’ll create
          appointment slots for the next few weeks in India Standard Time.
        </p>
        <ActionForm
          action={weeklyCounsellingAvailabilityAction}
          submit="Add weekly counselling slots"
        >
          <input
            type="hidden"
            name="institution_id"
            value={institutionId}
          />
          <fieldset>
            <legend>Available days</legend>
            <div className="form-grid">
              {[
                [1, "Monday"],
                [2, "Tuesday"],
                [3, "Wednesday"],
                [4, "Thursday"],
                [5, "Friday"],
                [6, "Saturday"],
                [7, "Sunday"],
              ].map(([day, label]) => (
                <label className="field" key={day}>
                  <span>
                    <input type="checkbox" name="weekdays" value={day} /> {label}
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
          <div className="form-grid">
            <label className="field">
              <span>Daily start time (IST)</span>
              <input type="time" name="start_time" required />
            </label>
            <label className="field">
              <span>Daily end time (IST)</span>
              <input type="time" name="end_time" required />
            </label>
            <label className="field">
              <span>Appointment length</span>
              <select name="duration_minutes" defaultValue="30">
                <option value="15">15 minutes</option>
                <option value="30">30 minutes</option>
                <option value="45">45 minutes</option>
                <option value="60">60 minutes</option>
                <option value="90">90 minutes</option>
                <option value="120">120 minutes</option>
              </select>
            </label>
            <label className="field">
              <span>Repeat for</span>
              <select name="weeks" defaultValue="4">
                <option value="1">1 week</option>
                <option value="2">2 weeks</option>
                <option value="4">4 weeks</option>
                <option value="6">6 weeks</option>
                <option value="8">8 weeks</option>
              </select>
            </label>
          </div>
          <p className="form-note">
            Existing bookings are kept. Overlapping times are skipped. Close
            individual dates below when your hours change for a particular day.
          </p>
        </ActionForm>
      </div>
    </div>
  );
}
