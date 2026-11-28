import test from "node:test";
import assert from "node:assert/strict";
import { canOpenDashboardSession, counsellingSessionState, counsellingSessionStatus, videoRoomTokenTtlSeconds, hostStartedTokenTtlSeconds } from "../src/lib/video-session-access";

test("video token lifetime never exceeds the appointment join window", () => {
  const startsAt = "2035-01-01T10:00:00.000Z";
  const endsAt = "2035-01-01T11:00:00.000Z";
  const opensAt = Date.parse(startsAt) - 15 * 60_000;
  const closesAt = Date.parse(endsAt) + 15 * 60_000;

  assert.equal(videoRoomTokenTtlSeconds(startsAt, endsAt, opensAt), 90 * 60);
  assert.equal(videoRoomTokenTtlSeconds(startsAt, endsAt, closesAt - 1000), 1);
  assert.equal(videoRoomTokenTtlSeconds(startsAt, endsAt, closesAt), null);
  assert.equal(videoRoomTokenTtlSeconds(startsAt, endsAt, opensAt - 1), null);
  assert.equal(videoRoomTokenTtlSeconds("invalid", endsAt, opensAt), null);
});

test("a host start opens the room independently of the scheduled date", () => {
  const start = "2035-01-01T10:00:00Z";
  const end = "2035-01-01T11:00:00Z";
  assert.equal(hostStartedTokenTtlSeconds(null, null, Date.parse(start)), null);
  assert.equal(hostStartedTokenTtlSeconds(start, end, Date.parse(start)), 60 * 60);
  assert.equal(hostStartedTokenTtlSeconds(start, end, Date.parse(start) - 1), null);
  assert.equal(hostStartedTokenTtlSeconds(start, end, Date.parse(end)), null);
  assert.equal(hostStartedTokenTtlSeconds("invalid", end), null);
});

test("old confirmed cards cannot offer start or join actions", () => {
  const old = { status: "confirmed", ends_at: "2026-11-20T04:30:00Z", live_ends_at: null, meeting_ended_at: null };
  const now = Date.parse("2026-11-28T04:30:00Z");
  assert.equal(counsellingSessionState(old, now), "closed");
  assert.equal(counsellingSessionStatus(old, now), "no_show");
  const ready = { ...old, ends_at: "2026-11-29T04:30:00Z" };
  assert.equal(counsellingSessionState(ready, now), "ready");
  assert.equal(counsellingSessionState({ ...ready, meeting_ended_at: "2026-11-28T04:00:00Z" }, now), "closed");
  assert.equal(counsellingSessionState({ ...ready, status: "completed" }, now), "closed");
  const live = { ...old, live_ends_at: "2026-11-28T05:00:00Z" };
  assert.equal(counsellingSessionState(live, now), "live");
  assert.equal(canOpenDashboardSession(live, now), false);
  assert.equal(canOpenDashboardSession(ready, now), true);
  assert.equal(canOpenDashboardSession({ ...ready, status: "completed" }, now), false);
  assert.equal(counsellingSessionState(live, Date.parse(live.live_ends_at)), "closed");
  assert.equal(counsellingSessionStatus(live, Date.parse(live.live_ends_at)), "completed");
  assert.equal(counsellingSessionState({ ...old, ends_at: "invalid" }, now), "closed");
});
