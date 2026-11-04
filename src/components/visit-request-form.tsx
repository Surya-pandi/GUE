"use client";

import { useEffect, useState } from "react";
import { ActionForm } from "@/components/action-form";
import { requestCampusVisitAction } from "@/app/actions";

function localDateTime(value: Date) {
  return new Date(value.getTime() - value.getTimezoneOffset() * 60_000)
    .toISOString()
    .slice(0, 16);
}

export function VisitRequestForm({
  institutionId,
}: {
  institutionId: string;
}) {
  const [startsAt, setStartsAt] = useState("");
  const [minimum, setMinimum] = useState("");
  useEffect(() => setMinimum(localDateTime(new Date())), []);
  const startsAtUtc = startsAt
    ? new Date(startsAt).toISOString()
    : "";

  return (
    <ActionForm action={requestCampusVisitAction} submit="Request a campus visit">
      <input type="hidden" name="institution" value={institutionId} />
      <input type="hidden" name="starts_at" value={startsAtUtc} />
      <label className="field">
        <span>Preferred visit date and time (your local time)</span>
        <input
          type="datetime-local"
          value={startsAt}
          min={minimum}
          onChange={(event) => setStartsAt(event.target.value)}
          required
        />
      </label>
      <label className="field">
        <span>Number of visitors (including you)</span>
        <input
          type="number"
          name="visitors"
          min={1}
          max={10}
          defaultValue={1}
          required
        />
      </label>
      <label className="field">
        <span>Anything we should know? (optional)</span>
        <textarea name="notes" rows={4} maxLength={2000} />
      </label>
      <p className="form-note">
        You can request any future date and time. The university will review
        your request and confirm the visit in your dashboard before you travel.
      </p>
    </ActionForm>
  );
}
