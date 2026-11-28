# Start a booked session at any time

1. Apply migrations through 041 first. Then run `supabase/migrations/042_host_started_counselling.sql` once in the connected Supabase SQL Editor. Do not rerun the earlier repair script if 039–041 are already installed.
2. Configure valid `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`, and the existing LiveKit webhook. Keep the webhook configured for attendance and room completion.
3. SMTP uses the existing `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, and `EMAIL_FROM`. Students with email notifications enabled receive a session-start email. Delivery is attempted immediately after the start response and retried by the alert worker.
4. Local Web Push keys were added to `.env.local`. Copy `NEXT_PUBLIC_WEB_PUSH_PUBLIC_KEY`, `WEB_PUSH_PRIVATE_KEY`, and `WEB_PUSH_SUBJECT` into deployment environment settings. Keep the private key secret and retain the same pair across deploys. Rebuild after changing the public key.
5. Set `NEXT_PUBLIC_SITE_URL` to the deployed HTTPS origin so emailed links open the right website. Localhost links only work on the development computer.
6. The repository schedules a GET to `/api/cron/counselling-alerts` every 15 minutes for retries, compatible with Vercel Hobby Schedules. Set `CRON_SECRET` in Vercel; scheduled path requests include `Authorization: Bearer <CRON_SECRET>`. The start route still attempts delivery immediately. Hobby scheduling jitter can add up to 15 minutes to retry runs. For faster retries, configure a separate authenticated scheduler, or use a plan supporting one-minute schedules with a one-minute jitter window. Local `next dev` does not run scheduled jobs. Failed deliveries remain queued and expire with the joining window.

## Use

- Host: open a confirmed appointment and choose **Start session and notify student**. Unstarted bookings can be started before or after their scheduled time. Only the assigned active counsellor, or an authorized university host for an unassigned booking, may start.
- Student: open the notification menu and choose **Enable device alerts**, then allow the browser prompt. Website alerts work without this permission. Email uses the student's saved email preference.
- The start action creates one website notification, one eligible email, and a push delivery for each subscribed device. Repeated clicks do not duplicate queued alerts. External delivery is retryable and at-least-once; a provider timeout can cause a duplicate email. Push notifications use an appointment tag to replace duplicates.
- An open waiting room refreshes every five seconds. Website notifications use Realtime plus a ten-second polling fallback. The student can also open the session directly from their dashboard.
- The live hour begins when the host starts. The scheduled booking stays unchanged. Hosts can extend the live session in 15-minute increments, to three hours. New joins stop 15 minutes after the live end; connected participants can leave or the host can end the call.
- Push requires a supported browser and HTTPS (localhost is supported for development). On iOS/iPadOS, use a supported Home Screen web app. OS settings, permissions, connectivity, and push providers can delay or block delivery.

## Check

Use separate host and student browser sessions. Book a future appointment, enable student device alerts, then start early from the host account. Check the website banner, notification history, email, and device alert. Repeat the start request to confirm only one notice is queued. A student or unrelated staff member must not be able to start it. This sends real notifications; use designated test accounts.
