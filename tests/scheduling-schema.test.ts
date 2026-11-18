import test from "node:test";
import assert from "node:assert/strict";
import { isMissingSchedulingTable, isMissingHostSessionSchema } from "../src/lib/scheduling-schema";

test("missing scheduling migrations are distinguished from permission and network failures", () => {
  assert.equal(isMissingSchedulingTable({ code: "PGRST205", message: "Could not find the table 'public.institution_counselling_weekly_hours' in the schema cache" }), true);
  assert.equal(isMissingSchedulingTable({ code: "42P01", message: 'relation "public.institution_counselling_blocks" does not exist' }), true);
  assert.equal(isMissingSchedulingTable({ code: "42501", message: "permission denied for table institution_counselling_weekly_hours" }), false);
  assert.equal(isMissingSchedulingTable({ code: "PGRST205", message: "Could not find another_table" }), false);
  assert.equal(isMissingSchedulingTable({ message: "fetch failed" }), false);
  assert.equal(isMissingSchedulingTable(null), false);
});

test("pending host-start migration shows setup guidance without masking unrelated failures", () => {
  assert.equal(isMissingHostSessionSchema({ code: "42703", message: "column counselling_appointments.live_ends_at does not exist" }), true);
  assert.equal(isMissingHostSessionSchema({ code: "PGRST204", message: "live_ends_at not found in schema cache" }), true);
  assert.equal(isMissingHostSessionSchema({ code: "42501", message: "permission denied live_ends_at" }), false);
  assert.equal(isMissingHostSessionSchema(null), false);
});
