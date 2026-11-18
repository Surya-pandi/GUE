import test from "node:test";
import assert from "node:assert/strict";
import { videoNotificationDestination } from "../src/lib/notification-routing";
test("video notices select the correct university and participant dashboard", () => {
  const notice = { type: "counselling_confirmation", id: "appointment", institutionId: "university", status: "confirmed", student: false };
  assert.equal(videoNotificationDestination(notice), "/institution/dashboard/counselling-requests?institution=university#appointment-appointment");
  assert.equal(videoNotificationDestination({ ...notice, student: true }), "/student/dashboard/counselling#appointment-appointment");
  assert.equal(videoNotificationDestination({ ...notice, counsellor: true }), "/counsellor/dashboard?appointment=appointment#appointment-appointment");
  assert.equal(videoNotificationDestination({ ...notice, type: "counselling_started" }), "/counselling/join/appointment");
  assert.equal(videoNotificationDestination({ ...notice, type: "counselling_started", status: "completed", student: true }), "/student/dashboard/counselling#appointment-appointment");
});
