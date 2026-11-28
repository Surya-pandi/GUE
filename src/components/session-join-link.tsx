"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { canOpenDashboardSession, counsellingSessionState } from "@/lib/video-session-access";

type Appointment = Parameters<typeof counsellingSessionState>[0] & { id: string };

// Never display an action from a stale dashboard snapshot without checking it.
export function SessionJoinLink({ appointment }: { appointment: Appointment }) {
  const [verified, setVerified] = useState<Appointment | null>(null);
  const [now, setNow] = useState<number | null>(null);

  useEffect(() => {
    let active = true;
    let checking = false;
    setVerified(null);
    const check = async () => {
      if (checking) return;
      checking = true;
      try {
        const response = await fetch(`/api/counselling/${appointment.id}/status`, { cache: "no-store" });
        if (!response.ok) throw new Error("Session unavailable");
        const state = await response.json();
        if (active) {
          setVerified(state.status === "confirmed" && !state.ended ? {
            ...appointment,
            live_ends_at: state.endsAt,
          } : null);
          setNow(Date.now());
        }
      } catch {
        if (active) setVerified(null);
      } finally { checking = false; }
    };
    void check();
    const refresh = window.setInterval(() => void check(), 10000);
    const clock = window.setInterval(() => setNow(Date.now()), 1000);
    return () => { active = false; window.clearInterval(refresh); window.clearInterval(clock); };
  }, [appointment.id, appointment.status, appointment.ends_at, appointment.live_ends_at, appointment.meeting_ended_at]);

  if (!verified || now === null || verified.id !== appointment.id) return null;
  const state = counsellingSessionState(verified, now);
  if (!canOpenDashboardSession(verified, now) || !canOpenDashboardSession(appointment, now)) return null;
  return <Link className="button" href={`/counselling/join/${appointment.id}`}>
    {state === "live" ? "Join live video call" : "Start video session"}
  </Link>;
}
