# Start video counselling at any hour

Apply `044_round_the_clock_counselling.sql`, then `045_participant_started_counselling.sql`, before deploying the updated application.

The booked student and authorized university host can each start a confirmed, unstarted session at any hour while its booking remains valid. Both see a start button. The first start begins the 60-minute timer and notifies the other participant: the student for a university start, or the assigned counsellor (university owner for unassigned appointments) for a student start. Repeated starts reuse the existing timer and notification. Completed and cancelled appointments cannot restart.

Website popups, email preferences and subscribed-device push delivery use the existing notification queues. SMTP and web push credentials must be configured; phone notifications require the recipient to enable device alerts. No live notifications were sent during automated testing.

Student start access does not grant university-only session end or extension permissions. Booking overlap protection and explicit blocked times remain in effect.

Apply migration `046_permanent_session_completion.sql` to enforce permanent completion in the database. Ended sessions cannot be reopened, extended, or have their end timestamp cleared. Students use **Request a new video session** to create a separate appointment and private room. The end endpoint closes database access before LiveKit cleanup; retries never reopen the appointment. Keep the signed LiveKit webhook configured: it also deletes ended rooms recreated with previously issued tokens. LiveKit cleanup and webhook delivery must be verified on the deployed service; database tests do not exercise the external video server.

Apply `047_close_expired_video_sessions.sql` after 046 and deploy the application together. An unstarted booking expires at its scheduled end; a started session expires at its live end (including any extension granted before expiry). This supersedes the earlier behavior that allowed unstarted appointments to be started indefinitely after their date. Booking is still available around the clock. University, student and counsellor dashboards use the same closure rule as the join page, token endpoint and status endpoint. Historical confirmed records are normalized to completed for expired live sessions or missed for unstarted expired bookings. Direct starts and attempts to extend expired rooms are rejected in the database. No existing expired appointment can be moved forward to reuse its room; the student must submit a fresh request.
