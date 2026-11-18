import test from "node:test";
import assert from "node:assert/strict";
import { videoRoomTokenTtlSeconds } from "../src/lib/video-session-access";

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
