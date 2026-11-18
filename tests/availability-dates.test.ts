import test from "node:test";
import assert from "node:assert/strict";
import { addCalendarDays, validCalendarDate, hourlySessionCount } from "../src/lib/availability-dates";
import config from "../next.config";

test("availability dates reject overflow and preserve calendar weeks across months", () => {
  assert.equal(validCalendarDate("2026-02-30"), false);
  assert.equal(validCalendarDate("2026-13-01"), false);
  assert.equal(validCalendarDate("invalid"), false);
  assert.equal(validCalendarDate("2028-02-29"), true);
  assert.equal(addCalendarDays("2026-12-28", 7), "2027-01-04");
  assert.equal(addCalendarDays("2026-03-01", -7), "2026-02-22");
});

test("opening hours must fit full counselling sessions", () => {
  assert.equal(hourlySessionCount("09:00", "17:00"), 8);
  assert.equal(hourlySessionCount("09:30", "10:29"), 0);
  assert.equal(hourlySessionCount("09:30", "10:30"), 1);
  assert.equal(hourlySessionCount("09:30", "11:00"), 1);
  assert.equal(hourlySessionCount("17:00", "09:00"), 0);
  assert.equal(hourlySessionCount("", "17:00"), 0);
});

test("video pages permit first-party camera and microphone access", async () => {
  const headers = await config.headers!();
  const policy = headers.find(item => item.source === "/:path*")?.headers.find(header => header.key === "Permissions-Policy")?.value;
  assert.equal(policy, "camera=(self), microphone=(self), geolocation=()");
});
