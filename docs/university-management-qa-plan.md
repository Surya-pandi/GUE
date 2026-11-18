# University management dashboard QA plan

## Access requirements

The institution dashboard requires an authenticated profile whose role is `institution_owner`, `institution_staff`, or `super_admin` (`src/components/dashboard.tsx`). A regular owner must own the selected institution through `institutions.owner_user_id`. Staff must have an active `institution_staff` row for that institution. The route is then gated again by the institution plan: `subscription_expires_at` must be later than the current time. A missing or expired value redirects every institution dashboard section except billing to `/institution/dashboard/billing`. Platform administrators use `/admin/dashboard`; the database `can_manage` function permits them even when a university plan has expired.

Owners with an incomplete university setup are redirected from the dashboard overview to the next setup step. To test the normal overview, the setup must be complete: profile, at least one course, required gallery photos, and (in the current completion flow) setup completion. For the booking schedule route, setup completion is not required, but an active plan is.

## Booking fixture requirements

Use a fresh local fixture with:

- An owner profile and institution with `owner_user_id` set to that profile.
- A future `subscription_expires_at` value.
- University weekly hours in `institution_counselling_weekly_hours` (migrations 039?040).
- Counsellors are optional. To test assignment, add an active counsellor, active staff membership, and counsellor working hours in the isolated fixture.

The dashboard count is the number of counsellor rows for that institution filtered to `status='active'`. Saving and blocking university availability works with zero counsellors. Do not create such a record in the connected project.

## Isolated test environment

`tests/database.test.ts` applies its listed SQL migration subset (including subscription migration 025 and counselling migration 037) to a new in-memory PGlite database per run. It does not apply migrations 026–036. Its fixture identities and rows use reserved `test.invalid` email addresses. Mutating scenarios run in rollback-bounded transactions or use disposable fixture rows. Run it with `npx tsx --test tests/database.test.ts` or run the full suite with `npm test`. Do not point the UI test server at the currently configured remote Supabase project for mutation scenarios.

The current fixture covers:

1. Owner plan/booking authorization and save-like weekly-hours upsert, preserving the break interval.
2. Booking-only staff access to `bookings` and denial of `staff` permission.
3. A blocked time disappearing from student availability and reappearing after the exception row is removed.
4. Existing video booking behavior, including break exclusion and double-booking prevention.
5. Storage authorization and database upload registration rules.

These are database and permission-contract checks. They do not execute Next.js server actions, the HTTP upload route, browser forms, or responsive layouts.

## Dedicated manual/browser scenarios

| Area | Procedure | Expected result |
| --- | --- | --- |
| Owner gate | Test with no expiry, expiry in the past, and expiry in the future. | No expiry/past expiry goes to billing; future expiry enters setup/dashboard. |
| Admin | Sign in as `super_admin`, visit `/admin/dashboard` and an institution dashboard with a fixture institution. | Admin routes work; verify institution-plan gate behavior separately. |
| Booking staff | Sign in as active staff with only `bookings`; open schedule, counselling requests, and visit requests; try staff, profile, courses, gallery, and billing actions. | Booking routes/actions work; unrelated areas/actions deny or redirect. |
| Weekly availability | Turn weekdays on/off; save valid hours; reload and compare; submit invalid/equal start/end times. | Saved weekday/hour state persists; invalid ranges show a validation error and do not write. |
| Block/restore | Add a future block; confirm overlapping public time disappears; restore it; confirm it returns. | A block applies to university availability and restore deletes only selected university block IDs in that institution. Existing bookings remain unchanged. |
| Upload success | Upload valid image and PDF fixtures with authorized roles. | Objects and metadata are recorded in the right category; public/private visibility follows file kind. |
| Upload failures | Test invalid type/size, quota, storage failure, metadata registration failure with cleanup success, and cleanup failure. | Invalid/storage errors are reported; metadata failure returns retryable 503 only after object cleanup; cleanup failure returns non-retryable 500 to prevent duplicates. |
| Protected routes | With no session and each role, visit owner, admin, counsellor, and student routes directly; invoke corresponding server actions with an unauthorized role. | Redirects and action permission checks deny access; no cross-institution data is returned. |
| Responsive | Repeat owner overview, schedule, counsellor, gallery, and billing at 1440px, 768px, and 390px widths. | No horizontal overflow, hidden controls, or overlapping notices. |

## Safety boundary

Use only local seeded fixtures or an isolated Supabase project for mutation testing. Do not alter the existing university's subscription, invite a real counsellor, submit payments, send invitations/emails, upload to its storage, or create/delete any live booking. External payment, email, and video providers need dedicated test credentials before integration tests are run.

## Optional assignment verification

Migration 040 is exercised after the historical booking checks in the database suite. Coverage includes booking without a counsellor, duplicate booking rejection, unauthorized assignment rejection, assigning and removing a counsellor, university blocks, confirmation reminders, and report inclusion. In an isolated browser fixture, also verify university owners and booking staff can join, extend, and end an unassigned session; unrelated users cannot. Live video integration has not been exercised by these database tests.

## Audit results (15 November 2026)

- Production `npm run build`: passed, including TypeScript and static generation.
- `npm test`: 60 tests passed. The new `tests/migrations.test.ts` applies all 41 migrations in numeric order to disposable PGlite, with Supabase platform schemas stubbed locally. This verifies migration compatibility, not every production integration.
- Production HTTP smoke checks on port 3100: passed public routes/assets, 46 internal links and anchors, protected page redirects, API authorization, and video API/webhook authentication.
- `git diff --check`: passed.

Fixed the LiveKit webhook being intercepted by the browser-login proxy; unified active host authorization for joining, ending, and extending sessions; scoped counsellor updates to the updated university record; excluded former hosts from queued reminder claims; preserved inactive assignments in the selector; and added appointment anchors for notification links. Database regression checks cover inactive staff rejection, owner hosting/extension, student rejection, and stale reminder exclusion.

Apply all pending migrations through `041_counselling_host_permissions.sql` before deploying the new routes. No migrations or test writes were sent to the connected database. The in-app browser returned no available browsers, so visual/responsive inspection and authenticated browser workflows remain unverified. Real video calls, email delivery, payment capture, and storage integration still require isolated provider credentials and fixtures.
