# GLOBAL UNIVERSITY EXPO

A Next.js App Router / TypeScript university discovery portal, built for Supabase PostgreSQL, Auth, and Storage. Branding is configurable. The repository contains the application, 41 SQL migrations, authorization tests, and deployment configuration.

## Run locally

```powershell
npm ci
npm run dev
```

Create `.env.local` with your Supabase and SMTP settings before using account or email features. Keep it private and do not commit it.

Open http://localhost:3000. The landing page is public, with its video hero, editorial journey panel with an orbital illustration and staggered discovery cards, study streams, and information sections. Visitors must register and log in before accessing university listings, profiles, courses, comparisons, or search suggestions. Signed-out visitors see a login invitation instead of university records on the landing page; discovery links and search submissions send them through login and preserve their destination. With blank Supabase variables, account forms explain that services are not connected. There are no fake university records, reviews, analytics, meeting links, or local mock accounts.

## Connect Supabase

Set `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` for local authentication and database access. Keep `SUPABASE_SERVICE_ROLE_KEY` server-only. Branding and background videos use their built-in defaults. For deployment, also set `NEXT_PUBLIC_SITE_URL` to your website's public URL so verification and password-reset links return to the correct site.

1. Create a Supabase project. Set `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` in `.env.local`. Existing `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` settings remain supported as a fallback. Keep `SUPABASE_SERVICE_ROLE_KEY` server-only; it is not used for login or registration.
2. Apply migrations 001 through 041 in numeric order using the Supabase SQL editor or migration tooling against the project database. Migration 037 adds counsellors, schedule rules, holidays, blackout ranges, secure appointments, overlap constraints, notifications, and reminder tracking. Migration 038 updates university favourite emails. It does not delete historical booking data.
3. In Supabase Auth, enable email verification, configure production SMTP, set the Site URL, and allow `http://localhost:3000/auth/callback` plus your production `/auth/callback` URL. Use PKCE-compatible confirmation/recovery email templates that return to the configured redirect URL. The callback exchanges the authorization code and preserves the session cookie.
4. Configure Auth signup/login/recovery rate limits and bot protection appropriate to your launch traffic. Auth endpoint throttling is owned by Supabase; application mutations also have database rate limits. Test the confirmation and password-recovery flow on the actual project before launch.
5. Create the intended administrator in Supabase Authentication (or register normally) and confirm its email. Copy its User UID. Open `supabase/admin-setup.sql`, replace `YOUR-USER-UUID` with that UUID, and run it in the trusted Supabase SQL editor. It creates or updates only that account?s profile with the `super_admin` role. The simplified setup script does not verify email confirmation or write an audit entry. Do not expose this setup script as an application endpoint.
6. Open `/admin` and sign in with that email and password. No shared admin password or service-role key is used for administrator login. Ordinary accounts cannot enter the admin workspace. Existing admin users can also use the normal login and open `/admin/dashboard`.

Never put an admin-assignment function in browser code or grant profile-role writes to authenticated users. Signup metadata always produces a student role. An institution application can create institution ownership; owner-approved membership can create staff access, but neither can assign administrators.

## Main workflows

- Public: landing page, login, student/institution registration, email callback, password recovery, privacy, and terms. The email worker independently requires its cron secret.
- Signed-in discovery: search universities by name, location, and published course names; URL-based filters, pagination, course discovery, institution detail pages, shortlist comparison, and external maps/tours. Login preserves the requested destination. Successful student registration opens `/student/details` to collect name, passing year, optional marks, optional cutoff, mobile number and parent phone. The registered email is displayed read-only. Email verification, when enabled, leads to the same details page. Saving opens the student dashboard; students without a completed profile are directed to details when opening their dashboard. Existing students will also need to complete these details.
- Student: verified account, editable profile and interests, saved institutions, enquiries, notifications, password recovery, and a reviewed account-deletion request.
- Institution: pending application, profile/course editing, private verification uploads, campus photography and tour submissions, enquiries, permission-scoped staff management, and counsellor invitations, schedules, holidays, and future-session reassignment.
- Counsellor: invited individual sign-in, weekly hours and breaks, unavailable dates, assigned student appointments, attendance history, and private video sessions.
- Administrator: institution review and publication, private document review, explicit public-media approval, course categories, student list, audit log, and account-retention settings.

Completed university profiles and their course changes publish automatically. Photos are enabled automatically and appear when their university is published; upload only images intended for students. Verification documents stay in a private bucket and are retrieved with short-lived signed download URLs. The media and document permissions are distinct. Owners may manage their institution; staff receive only explicitly assigned permissions.

Each new favourite sends an email to the university's registered email address. Repeated save clicks while the favourite exists do not send duplicates. Removing a favourite and adding it again sends a new email. Student name and email are included in the transactional email copies to the student and university contacts, never in public profiles or dashboard notifications.

All application table writes go through a narrow set of authorization-checking SQL functions. Users cannot write roles, verification status, or audit logs directly. RLS limits reads, including private reviews and each student's records. The web application uses the user's Supabase session, not a service-role bypass. Only the email worker uses the server-only service-role key.

## Admin workspace and removal

For an existing database, apply `007_admin_management.sql` and `008_admin_deletion.sql` before opening the updated admin dashboard. These changes add removal/restore metadata, administrator-only deletion functions, and a durable Storage cleanup queue. The source changes do not automatically apply SQL to your connected Supabase project or grant anyone administrator privileges.

The admin workspace includes live platform counts, application review, university and student search, institution profile management, enquiries, course categories, platform settings, and audit logs.

- **Remove from discovery:** hides the university. A reason and confirmation are required. Restore returns it to pending review; a separate approval is required to publish it again.
- **Permanently delete university:** requires typing `DELETE` and a reason. Deletes the university, courses, enquiries, staff links, and associated records. The owner keeps their login account. Administrator audit history is retained.
- **Permanently delete student:** requires typing `DELETE` and a reason. Deletes the Auth user, profile, enquiries, saved universities, notifications, interests, and deletion request. Administrator and institution accounts cannot be deleted through this function. Pending student deletion requests are marked in the student list. Historical audit actors are anonymized and an administrative deletion record is retained.
- **Uploaded files:** database deletion transactionally queues file paths, then the application removes files through the Supabase Storage API. If Storage fails or more than 100 files remain, use **Removed universities ? Retry file cleanup** until no files remain. Pending files are not yet permanently erased; public media URLs may remain accessible until cleanup succeeds.

Every removal, restoration, and permanent deletion checks the current administrator role in both the server action and the database. No application UI can promote an account. Database tests cover role rejection, confirmation checks, privileged-account protection, cascades, audit history, and cleanup retention. Test live sign-in and Storage cleanup on your Supabase project after applying the migrations.

## Video counselling

Times are stored as `timestamptz` in UTC. The scheduling form converts the browser's local selection to an explicit UTC instant. Bookings display the browser's time zone after hydration, with a consistent India-time server fallback.

University managers invite counsellors by email; each invitation creates an individual Supabase Auth account without giving the university a password. Counsellors set weekly hours, breaks, and one-off unavailable periods. University managers configure timezone, minimum notice, maximum advance booking, and holidays. The default session duration is 60 minutes. Slot lookup and assignment run on the server; database exclusion constraints prevent counsellor and student overlaps even during simultaneous requests. A session is confirmed immediately with the university team; counsellor assignment is optional. Migration 039 stores university weekly hours, and 040 allows bookings without a counsellor, with one university-hosted session at a time. Managers can assign a counsellor later from Counselling requests or return a future booking to the university team. Existing sessions remain intact if a counsellor is deactivated, and managers can reassign future sessions to an active counsellor whose schedule permits that time.

The private LiveKit join route issues a room-scoped, short-lived token only after checking the signed-in user is the student, assigned counsellor, or an authorized university booking manager for a session without a counsellor. Camera and microphone start off; screen sharing, waiting status, leave, counsellor-controlled 15-minute extensions, and explicit end-for-everyone are supported. Signed LiveKit webhooks record participant attendance and session start/end. A scheduled end time alone does not mark an appointment completed. Calls are not recorded. Students can cancel or reschedule future appointments from their session list and provide one rating and optional feedback after completion.

Students and counsellors receive saved dashboard notifications, an in-header unread-count dropdown, transactional confirmation email, and a 10-minute email/in-app reminder. Reminder delivery is claimed transactionally and retried with a unique delivery row per appointment and recipient. The Supabase reminder function runs once a minute and does not use Vercel Hobby cron for minute-level work.

Students can cancel or request rescheduling before the configured cutoff (default 24 hours). Rescheduling is a **request-and-rebook workflow**: staff communicate an alternative, close the old request, and the student books an available replacement. It is not an automatic calendar move. Staff can only mark confirmed sessions complete after they start.

## Email delivery

Application outbox emails and counselling confirmations/reminders use SMTP through Nodemailer. Auth confirmation/recovery mail is sent by Supabase's own SMTP configuration, independently of the application outbox. Keep SMTP credentials server-side and out of git. Configure the same SMTP host, port, username, password, and sender for the Vercel app and the Supabase reminder function. Supabase Edge Functions block outbound ports 25 and 587, so use an SMTP provider endpoint reachable on port 465 for the reminder function.

Application notifications and outbox insertion share the database transaction. `/api/cron/email` requires `Authorization: Bearer <CRON_SECRET>` and claims at most 20 queued emails with `FOR UPDATE SKIP LOCKED`. Delivery retries with backoff and stops after eight attempts. Monitor failed/exhausted rows in `email_outbox`. SMTP cannot guarantee exactly-once delivery if the server accepts a message but the queue update fails.

`vercel.json` invokes the general outbox and session-alert retry workers every 15 minutes using Vercel Schedules, compatible with Hobby's 15-minute minimum interval and jitter window. Session-start delivery is attempted immediately by the start route; the schedule retries failures. Counselling reminders are separate and run from Supabase Cron. Add `EMAIL_FROM`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SUPABASE_SERVICE_ROLE_KEY`, and `CRON_SECRET` to Vercel. If deployment reports "Schedule jitter (15 minutes) exceeds the cron cadence (1 minutes)", ensure the deployed commit contains the updated `*/15 * * * *` alert schedule. Redeploying an older commit will reuse its invalid configuration.

### Supabase reminder worker setup

1. Deploy `supabase/functions/counselling-reminders` with the Supabase CLI and set the function secrets `SMTP_HOST`, `SMTP_PORT` (use `465`), `SMTP_USER`, `SMTP_PASS`, `EMAIL_FROM`, `SUPABASE_SERVICE_ROLE_KEY`, `GUXPO_SITE_URL`, and a unique `REMINDER_WORKER_SECRET`. The function is configured with `verify_jwt = false`; it rejects requests without the separate `x-worker-secret` value.
2. Enable Supabase `pg_cron`, `pg_net`, and Vault. Store the Supabase project URL, service key, and the same worker secret in Vault using the Supabase SQL editor (enter actual secret values there; never commit them):

   ```sql
   select vault.create_secret('https://YOUR-PROJECT.supabase.co', 'project_url');
   select vault.create_secret('YOUR-SUPABASE-SERVICE-ROLE-KEY', 'service_key');
   select vault.create_secret('YOUR-REMINDER-WORKER-SECRET', 'worker_secret');
   ```

3. Schedule the worker once per minute:

   ```sql
   select cron.schedule(
     'guxpo-counselling-reminders', '* * * * *',
     $$ select net.http_post(
       url := (select decrypted_secret from vault.decrypted_secrets where name='project_url') || '/functions/v1/counselling-reminders',
       headers := jsonb_build_object(
         'Content-Type','application/json',
         'apikey',(select decrypted_secret from vault.decrypted_secrets where name='service_key'),
         'x-worker-secret',(select decrypted_secret from vault.decrypted_secrets where name='worker_secret')
       ), body := '{}'::jsonb
     ); $$
   );
   ```

   Check job history in Supabase Cron and inspect `counselling_reminder_deliveries` for failures. The database claim function uses row locks and delivery uniqueness, so overlapping invocations cannot claim the same unexpired lease.

### LiveKit server setup

Set `LIVEKIT_URL` (the secure `wss://` public URL), `LIVEKIT_API_KEY`, and `LIVEKIT_API_SECRET` on Vercel only. Configure the LiveKit server with the matching key/secret and add its webhook destination as `https://guxpo.com/api/webhooks/livekit`. Do not enable recording/egress for this deployment. For self-hosting, use the LiveKit VM deployment guide or Docker Compose behind trusted TLS; expose the required WebRTC UDP range and TCP fallback in the cloud firewall. A free LiveKit server binary still needs a paid VM, public IP/domain, TLS, bandwidth, and ongoing maintenance; media egress and network capacity are real costs. See [LiveKit deployment](https://docs.livekit.io/transport/self-hosting/deployment/) and [LiveKit ports and firewall](https://docs.livekit.io/transport/self-hosting/ports-firewall/).

## Installable app (PWA)

The app includes a web manifest, standalone display mode, home-screen icons, and a service worker. Deploy over HTTPS (localhost also works for development). Use **Install app** in the header: supported browsers offer an install prompt; other browsers show installation instructions. On iPhone/iPad, open the site in Safari and use Share → Add to Home Screen. The install option is hidden when running as a standalone app.

Only `/offline.html` is cached. Offline navigation shows a reconnect screen; account pages, university records, and API responses are not cached. Authentication requires a connection. `/manifest.webmanifest`, `/sw.js`, and `/offline.html` are publicly accessible without authentication. The worker uses network-only navigation with an offline fallback, so deployments do not serve stale account pages. Bump the `gue-offline-v2` cache version in `public/sw.js` when updating the offline document.

The homepage overlays compact editorial text on the campus film, with a subtle gradient behind the copy. On mobile, the copy sits near the bottom to keep the upper footage clear. The video autoplays without a visible playback button and respects reduced-motion preferences.

## Media and brand configuration

- `NEXT_PUBLIC_BRAND_NAME`: defaults to GLOBAL UNIVERSITY EXPO.
- `NEXT_PUBLIC_BRAND_LOGO`: defaults to `/images/global-university-expo.png`, the supplied full-name logo used in the responsive header and footer. The original artwork is preserved; CSS clips its outer padding. `/images/gue-logo.png` is the supplied compact mark used as the site icon. Both files are in `public/images/`.
- `NEXT_PUBLIC_SITE_URL`: absolute canonical URL; also used for Auth callbacks and upload origin checks. Restart/rebuild after changing public environment variables.
- `NEXT_PUBLIC_CONTACT_EMAIL`: optional real operator contact.
- `NEXT_PUBLIC_HERO_VIDEO`: enabled by default; set to `false` to use the plain hero background. The supplied `/public/videos/desktop-intro.mp4` plays above 640px and `/public/videos/mobile-intro.mp4` plays at 640px and below. Only the selected video loads, and the source updates when the viewport changes. Videos autoplay muted, inline, and looping. No placeholder image is shown while loading; disabled video, reduced-motion preferences, and playback errors leave the plain background behind the text.
- Supplied campus photography is illustrative. Credits are in `public/images/CREDITS.md`. Replace it with approved institution/company assets if preferred.

The previous poster assets remain in `public/images/` but are no longer displayed in the hero. The background videos were supplied as `desktop background video.mp4` and `mobile background video.mp4` and copied unchanged into `public/videos/`. Institution photos are separate database-backed assets; generic photos are never used as institution evidence.

## Verify

```powershell
npm run typecheck
npm test
npm run build
npm start
# In another terminal, with blank service variables:
node scripts/smoke.mjs
```

Database tests use PGlite (PostgreSQL in WebAssembly) with Supabase Auth/Storage schema stubs. They exercise migrations, RLS, role escalation defenses, overlap constraints, capacity accounting, cancellation, reporting access, and publication. They are not a substitute for live Supabase Auth, PostgREST, Storage, SMTP, LiveKit, or multi-connection load tests.

## Vercel deployment and launch

Import this repository into Vercel using the Next.js preset. Install with `npm ci`, build with `npm run build`, and configure the environment variables before building. Set the production canonical URL and Supabase redirect allowlist. This repository has not been deployed or connected to a live Supabase project.

Before a public launch, supply the operator's identity/contact and final legal/privacy text, real verified institution records, approved brand/media assets, an authenticated SMTP sender, LiveKit hosting and webhook configuration, monitoring, and backup/retention procedures. The privacy and terms routes transparently identify the missing operator-specific details.

Account deletion and record retention require an administrator procedure; the configured retention period is policy metadata, not an automatic cleanup job. To delete an account, review its request and dependent institution/audit records, apply the operator's retention/anonymization policy, then delete the Auth account using trusted administration.

Browser-based visual and live service testing require a connected browser and real service configuration. In this build session the in-app browser was unavailable, so no claim of completed visual or live integration QA is made.

Technical references: [Next.js App Router](https://nextjs.org/docs/app), [Supabase SSR](https://supabase.com/docs/guides/auth/server-side/creating-a-client).

Database terminology: apply migration 009, then 010 to existing installations. Migration 010 renames the media table to `university_media` and preserves its data and access policies. Deploy the matching application changes together with this migration. Historical migration files retain the old names so existing databases can be upgraded.

Student profile setup: apply `011_student_profile_details.sql` and `012_optional_student_marks.sql` before deploying the details page. It adds private profile fields and a student-only save function without granting direct table writes. Marks and cutoff are numeric scores (not assumed to be percentages).

Apply `013_student_district.sql` to enable the optional District field in the student dashboard profile form. District is stored privately on the student profile and saved using the existing authorized profile workflow.

## University profile setup

Apply migrations through `021_automatic_university_publication.sql`. University setup now follows Profile -> Courses -> Gallery. Saving a profile advances to courses, saving programmes advances to gallery, and uploading the final required gallery photo finishes setup when the profile and courses are complete. Earlier sections remain accessible. Existing approved universities retain access.

Setup requires a saved university name, overview, city, state, address, phone, at least one course, and at least three photos in each of Campus, Hostel, Infrastructure, Labs, Library, Sports, and Other. Verification documents are no longer requested or required. Existing uploaded documents remain private and available to administrators; no records or files are deleted. Publication happens automatically after setup is complete.

## Course selections and quota fees

Apply `015_course_catalog_and_fees.sql` after migration 014 before using the new course forms. Common programmes across 19 streams and degree selections include custom entries for unlisted programmes. Counselling and management quota fees each accept an optional From/To pair in INR, with a shared fee period (per year, per semester, or entire course). Fixed fees use equal bounds. Both application and database validate ranges. Existing fees remain available without guessing their quota. New ranges appear on university profiles, course discovery, comparison, and administrator review; the lowest supplied fee is used by the existing budget filter. University profiles publish automatically after setup; courses and photos need no approval.

## Multiple programme availability

Apply `016_course_selection.sql` after migration 015. Universities select multiple streams and multiple degrees per stream using checkboxes. A course checkbox selects that course for all checked degrees; individual degree checkboxes allow exceptions. Select-all applies only to displayed courses and selected degrees. Unchecked streams/degrees are excluded from the submission without deleting saved programmes. Search narrows the course list. Only explicitly selected course/degree combinations are saved. Each programme has its own optional duration, eligibility, description, and counselling/management fee ranges in the review section. Shared duration and fee ranges can be explicitly applied to all selected programmes or one stream/degree group; blank shared fields leave existing details unchanged, and each programme can still be edited individually. Unlisted courses and degrees can be added as custom options. Existing programmes are labelled already added; edit their details in the existing course list. A selection of up to 100 programmes is saved in one transaction, preserving existing programmes and preventing duplicate selections. During setup, saving advances to the gallery as before.

Gallery upload forms accept up to 20 images per batch in each category (JPEG/PNG/WebP, 5 MB per image). Each file has an editable description and a separate upload result. Requests run sequentially; successful files are excluded from retries, and uncertain network/storage-registration failures require checking the gallery or contacting support before resubmission. Setup navigation waits for a fully successful batch. Existing server quotas and university publication permissions still apply.

Apply `018_gallery_minimum_photos.sql` after migration 017 to enforce three successfully registered photos per gallery category at setup completion. Existing uploads count, and partial batches can be completed later. Established setup completion is preserved. No files are deleted.

## Automatic gallery photos

Apply `019_automatic_gallery_photos.sql` after migration 018. New and previously pending photos no longer require individual approval. University profiles publish after setup; virtual tours also publish automatically after migration 021. The first photo becomes the cover if none exists. Photos remain in their original storage bucket and are delivered through `/api/media` with short-lived signed URLs, subject to publication/manager permissions. Existing private documents are not exposed or moved. Admin review shows gallery photos without approval controls.

Apply `020_google_maps_short_links.sql` after migration 019 to accept HTTPS Google Maps share links on `maps.app.goo.gl` in the tour form. Exact-host validation and media-management permissions remain enforced.

Apply `021_automatic_university_publication.sql` after migration 020 to eliminate university, course, and tour approval steps. Completed pending universities publish automatically, and subsequent profile/course edits remain published. Draft universities must still finish setup. Removed, suspended, and rejected records are preserved without reinstatement. Admin approval forms are removed; removal, restoration, account management, and deletion controls remain available. Internal `approved` status values are retained for compatibility with existing discovery and booking policies, not as a claim of human verification.

### Availability checks

Students can check online counselling and campus-visit times separately from a university profile. Counselling appointments are 60 minutes; campus-visit results show opening and closing times plus remaining visitor places. Universities can publish weekly hours for both services or add one-time exceptions. Students can request a listed time, and universities manage counselling confirmations from their dashboard.

Migration `041_counselling_host_permissions.sql` unifies host authorization for joining, ending and extending video sessions, requires active counsellor/staff membership, and excludes previous hosts from pending reminder deliveries. Apply it before deploying the updated video routes.


## Round-the-clock video booking

Apply `supabase/migrations/044_round_the_clock_counselling.sql` after migration 043 before deploying this update. Students can book for now or reserve hourly times on any day, including midnight. Weekly opening hours, holidays and minimum notice no longer restrict video bookings; explicit university blocks, existing reservations, the advance-booking limit and listing eligibility still apply. Campus visits are unchanged. Calls remain 60 minutes from the university host's start, with the existing host extension controls.

Starting a session already queues the student's website notification, email (when enabled in their preferences), and push messages for their subscribed devices in one transaction. The start route delivers email and push after responding. Configure application SMTP, `EMAIL_FROM`, `SUPABASE_SERVICE_ROLE_KEY`, `NEXT_PUBLIC_WEB_PUSH_PUBLIC_KEY`, `WEB_PUSH_PRIVATE_KEY` and `WEB_PUSH_SUBJECT`; retain the session-alert retry worker. Students must enable device alerts on their phone; iPhone/iPad users may need to open the installed Home Screen app. Email goes to the student's account email, which can be received in their phone's mail app. Session-start website popups remain visible until dismissed and link to the room.

Automated tests cover 24 hourly choices without a weekly schedule, midnight and immediate booking, overlap protection, blocked times, host authorization, and deduplicated email/push queue insertion. Actual mobile push and email delivery require a configured deployment and real-device verification.
