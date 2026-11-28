const JOIN_EARLY_MS = 15 * 60_000;
const JOIN_LATE_MS = 15 * 60_000;

export function counsellingSessionState(appointment: {
  status: string;
  ends_at: string;
  live_ends_at: string | null;
  meeting_ended_at: string | null;
}, now = Date.now()): "ready" | "live" | "closed" {
  if (appointment.status !== "confirmed" || appointment.meeting_ended_at) return "closed";
  const deadline = Date.parse(appointment.live_ends_at || appointment.ends_at);
  if (!Number.isFinite(deadline) || now >= deadline) return "closed";
  return appointment.live_ends_at ? "live" : "ready";
}

export function counsellingSessionStatus(appointment: Parameters<typeof counsellingSessionState>[0], now = Date.now()) {
  if (appointment.status !== "confirmed") return appointment.status;
  if (counsellingSessionState(appointment, now) !== "closed") return "confirmed";
  return appointment.live_ends_at || appointment.meeting_ended_at ? "completed" : "no_show";
}

export function canOpenDashboardSession(appointment: Parameters<typeof counsellingSessionState>[0], now = Date.now()) {
  // Historical appointments stay read-only even if an old room has a later live end.
  return Date.parse(appointment.ends_at) > now && counsellingSessionState(appointment, now) !== "closed";
}

export function hostStartedTokenTtlSeconds(startedAt: string | null, liveEndsAt: string | null, now = Date.now()) {
  if (!startedAt || !liveEndsAt) return null;
  const start = Date.parse(startedAt);
  const end = Date.parse(liveEndsAt);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start || now < start) return null;
  const seconds = Math.floor((end - now) / 1000);
  return seconds > 0 ? seconds : null;
}

export function videoRoomTokenTtlSeconds(
  startsAt: string,
  endsAt: string,
  now = Date.now(),
) {
  const start = new Date(startsAt).getTime();
  const end = new Date(endsAt).getTime();
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return null;

  const opensAt = start - JOIN_EARLY_MS;
  const closesAt = end + JOIN_LATE_MS;
  if (now < opensAt || now >= closesAt) return null;

  const ttlSeconds = Math.floor((closesAt - now) / 1000);
  return ttlSeconds > 0 ? ttlSeconds : null;
}
