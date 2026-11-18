import test from "node:test";
import assert from "node:assert/strict";
import {
  BOOKING_MANAGEMENT_PERMISSION,
  canAccessInstitutionSection,
  canManageInstitutionSection,
} from "../src/lib/institution-permissions";

test("booking staff can manage availability but not unrelated or owner-only sections", () => {
  const permissions = new Set([BOOKING_MANAGEMENT_PERMISSION]);
  assert.equal(canAccessInstitutionSection("schedule", false, permissions), true);
  assert.equal(canAccessInstitutionSection("counselling-requests", false, permissions), true);
  assert.equal(canAccessInstitutionSection("visit-requests", false, permissions), true);
  assert.equal(canAccessInstitutionSection("courses", false, permissions), false);
  assert.equal(canAccessInstitutionSection("staff", false, permissions), false);
  assert.equal(canAccessInstitutionSection("interested-students", false, permissions), false);
  assert.equal(canAccessInstitutionSection("interested-students", false, new Set(["enquiries"])), true);
  assert.equal(canManageInstitutionSection("schedule", permissions), true);
  assert.equal(canManageInstitutionSection("staff", permissions), false);
});

test("owners can access every institution section", () => {
  assert.equal(canAccessInstitutionSection("staff", true, new Set()), true);
  assert.equal(canAccessInstitutionSection("billing", true, new Set()), true);
});
