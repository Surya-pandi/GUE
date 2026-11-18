"use client";

import { useState } from "react";

export function CounsellorBreakToggle({
  startsAt,
  endsAt,
}: {
  startsAt: string;
  endsAt: string;
}) {
  const [enabled, setEnabled] = useState(Boolean(startsAt && endsAt));
  const [breakStart, setBreakStart] = useState(startsAt);
  const [breakEnd, setBreakEnd] = useState(endsAt);

  return (
    <>
      <button
        className="button secondary"
        type="button"
        aria-pressed={enabled}
        onClick={() => setEnabled((current) => !current)}
      >
        Break: {enabled ? "On" : "Off"} · Turn {enabled ? "off" : "on"}
      </button>
      {enabled && (
        <div className="form-grid">
          <label className="field"><span>Break starts</span><input name="break_starts_at" type="time" value={breakStart} onChange={(event) => setBreakStart(event.target.value)} required /></label>
          <label className="field"><span>Break ends</span><input name="break_ends_at" type="time" value={breakEnd} onChange={(event) => setBreakEnd(event.target.value)} required /></label>
        </div>
      )}
    </>
  );
}
