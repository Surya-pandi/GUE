const JOIN_EARLY_MS = 15 * 60_000;
const JOIN_LATE_MS = 15 * 60_000;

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
