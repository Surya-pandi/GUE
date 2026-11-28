"use client";

import { useState } from "react";
import { PushNotificationSettings } from "@/components/push-notification-settings";
import { ActionForm } from "@/components/action-form";
import { requestCounsellingAction } from "@/app/actions";

export type CounsellingDay = { date: string; times: string[]; failed: boolean };

export function CounsellingBookingPicker({ days, institutionId, timezone, rescheduleId }: {
  days: CounsellingDay[]; institutionId: string; timezone: string; rescheduleId: string;
}) {
  const [date, setDate] = useState(days.find(day => day.times.length)?.date || days[0].date);
  const [selected, setSelected] = useState("");
  const day = days.find(day => day.date === date)!;
  const timeLabel = (value: string) => new Intl.DateTimeFormat("en-IN", { timeZone: timezone, hour: "numeric", minute: "2-digit" }).format(new Date(value));
  return <div className="counselling-picker">
    {!rescheduleId && <section className="record">
      <h2>Book for now</h2>
      <p>Booking is open 24 hours a day. Request a 60-minute session now, subject to existing bookings and blocked times. Either you or the university can start the booked call at any time.</p>
      <ActionForm action={requestCounsellingAction} submit="Book for now">
        <input type="hidden" name="institution_id" value={institutionId} />
        <input type="hidden" name="book_now" value="true" />
        <label className="field"><span>What would you like to discuss? (optional)</span><textarea name="notes" maxLength={2000} rows={3} /></label>
      </ActionForm>
    </section>}
    <p>Enable alerts on this phone to receive a popup when your university starts. Email alerts use your account email and notification settings.</p>
    <PushNotificationSettings />
    <h2>1. Choose an available day</h2>
    <p>All times are in {timezone}. Each video appointment lasts 60 minutes.</p>
    <div className="counselling-days" aria-label="Appointment dates">
      {days.map(item => <button type="button" key={item.date} aria-pressed={date === item.date}
        className={`counselling-day ${date === item.date ? "selected" : ""}`}
        onClick={() => { setDate(item.date); setSelected(""); }}>
        <strong>{new Intl.DateTimeFormat("en-IN", { timeZone: "UTC", weekday: "short", day: "numeric", month: "short" }).format(new Date(`${item.date}T12:00:00Z`))}</strong>
        <span>{item.failed ? "Check unavailable" : item.times.length ? `${item.times.length} available` : "No times"}</span>
      </button>)}
    </div>
    <div aria-live="polite">
      {day.failed ? <p className="alert error">We couldn’t load this day. Refresh the page to try again.</p> : !day.times.length ? <p className="availability-result">No open times on this day. Choose another day or browse the next week.</p> : <>
        <h2>2. Pick a time</h2>
        <div className="counselling-times" aria-label="Available appointment times">
          {day.times.map(time => <button type="button" key={time} className={`button ${selected === time ? "" : "secondary"}`} aria-pressed={selected === time} onClick={() => setSelected(time)}>{timeLabel(time)}</button>)}
        </div>
      </>}
    </div>
    {selected && <section className="counselling-confirmation">
      <h2>3. {rescheduleId ? "Confirm your new time" : "Confirm your appointment"}</h2>
      <p><strong>{new Intl.DateTimeFormat("en-IN", { timeZone: timezone, dateStyle: "full" }).format(new Date(selected))} · {timeLabel(selected)}</strong></p>
      <p>Either you or your university team can start the call at any time. When your counsellor starts, you will receive a website alert and can join immediately. Enable device alerts from the notification menu to receive them outside the website.</p>
      <ActionForm key={selected} action={requestCounsellingAction} submit={rescheduleId ? "Confirm reschedule" : "Book video counselling"}>
        <input type="hidden" name="institution_id" value={institutionId} />
        <input type="hidden" name="requested_starts_at" value={selected} />
        {rescheduleId && <input type="hidden" name="reschedule_id" value={rescheduleId} />}
        {rescheduleId ? <p>Your original appointment notes will be kept. Your existing appointment is replaced only when the new time is successfully booked.</p> : <label className="field"><span>What would you like to discuss? (optional)</span><textarea name="notes" maxLength={2000} rows={3} /></label>}
        <p className="form-note">Your time is reserved when confirmation succeeds. If someone books it first, refresh and choose another time.</p>
      </ActionForm>
    </section>}
  </div>;
}
