import assert from "node:assert/strict";
import type { PGlite } from "@electric-sql/pglite";

export async function checkHostStartedCounselling(db: PGlite) {
  const owner = "80000000-0000-4000-8000-000000000001";
  const student = "80000000-0000-4000-8000-000000000002";
  const stranger = "80000000-0000-4000-8000-000000000003";
  const institution = "80000000-0000-4000-8000-000000000004";
  const appointment = "80000000-0000-4000-8000-000000000005";
  await db.exec(`insert into auth.users(id,email) values('${owner}','host@example.invalid'),('${student}','student@example.invalid'),('${stranger}','stranger@example.invalid');
    insert into public.institutions(id,owner_user_id,name,slug,institution_type,official_email,city,state,subscription_expires_at)
      values('${institution}','${owner}','Host start fixture','host-start-fixture','University','host@example.invalid','Test','Test',now()+interval '100 days');
    insert into public.counselling_appointments(id,institution_id,student_id,starts_at,ends_at,room_name)
      values('${appointment}','${institution}','${student}',now()+interval '20 days',now()+interval '20 days 1 hour','host-start-test');
    insert into public.web_push_subscriptions(user_id,endpoint,p256dh,auth) values('${student}','https://fcm.googleapis.com/test','test-key','test-auth');
    update public.profiles set full_name='Example Student',phone='9876543210',education_level='Higher secondary',district='Chennai',year_passed=2025 where id='${student}';
    insert into public.saved_institutions(student_id,institution_id) values('${student}','${institution}');`);
  const asUser = async (id: string) => { await db.exec("reset role; set role authenticated;"); await db.query("select set_config('request.jwt.claim.sub',$1,false)", [id]); };
  await asUser(student);
  await assert.rejects(db.query("select * from public.university_student_details($1,'favourites')", [institution]), /permission/);
  await asUser(stranger);
  await assert.rejects(db.query("select * from public.university_student_details($1,'video')", [institution]), /permission/);
  await assert.rejects(db.query("select public.start_video_counselling($1)", [appointment]), /Only the booked/);
  assert.equal((await db.query("select * from public.web_push_subscriptions")).rows.length, 0);
  await asUser(owner);
  for (const source of ["favourites", "video"]) {
    const details = await db.query<{ student_id: string; full_name: string; phone: string }>("select * from public.university_student_details($1,$2)", [institution, source]);
    assert.equal(details.rows.length, 1);
    assert.equal(details.rows[0].student_id, student);
    assert.equal(details.rows[0].full_name, "Example Student");
    assert.equal(details.rows[0].phone, "9876543210");
    assert.equal("marks" in details.rows[0], false);
    assert.equal("parent_phone" in details.rows[0], false);
  }
  const first = (await db.query<{ id: string }>("select public.start_video_counselling($1) as id", [appointment])).rows[0].id;
  const second = (await db.query<{ id: string }>("select public.start_video_counselling($1) as id", [appointment])).rows[0].id;
  assert.equal(first, second);
  assert.equal((await db.query<{ duration: number }>("select public.extend_video_counselling($1) as duration", [appointment])).rows[0].duration, 75);
  await asUser(student);
  await assert.rejects(db.query("select public.manage_video_counselling($1,'cancel')", [appointment]), /session has started/);
  await db.exec("reset role");
  const state = (await db.query<{ early: boolean; minutes: number }>("select meeting_started_at < starts_at as early, extract(epoch from (live_ends_at-meeting_started_at))/60 as minutes from public.counselling_appointments where id=$1", [appointment])).rows[0];
  assert.equal(state.early, true);
  assert.equal(Number(state.minutes), 75);
  assert.equal((await db.query("select * from public.notifications where notification_type='counselling_started' and related_entity_id=$1", [appointment])).rows.length, 1);
  assert.equal((await db.query("select * from public.email_outbox where notification_id=$1", [first])).rows.length, 1);
  assert.equal((await db.query("select * from public.claim_counselling_start_emails($1)", [first])).rows.length, 1);
  assert.equal((await db.query("select * from public.claim_counselling_start_emails($1)", [first])).rows.length, 0);
  assert.equal((await db.query("select * from public.claim_counselling_push($1)", [first])).rows.length, 1);
  assert.equal((await db.query("select * from public.claim_counselling_push($1)", [first])).rows.length, 0);
  await db.query("update public.counselling_appointments set status='completed' where id=$1", [appointment]);
  const recipients = (await db.query<{ user_id: string }>("select user_id from public.notifications where notification_type='counselling_completed' and related_entity_id=$1", [appointment])).rows.map(row => row.user_id);
  assert.deepEqual(new Set(recipients), new Set([owner, student]));
  await db.exec("update public.email_outbox set locked_until=null; update public.counselling_push_outbox set locked_until=null;");
  assert.equal((await db.query("select * from public.claim_counselling_start_emails($1)", [first])).rows.length, 0);
  assert.equal((await db.query("select * from public.claim_counselling_push($1)", [first])).rows.length, 0);
  await asUser(owner);
  await assert.rejects(db.query("select public.start_video_counselling($1)", [appointment]), /no longer available/);
  await db.exec("reset role");
  await db.query("update public.institutions set verification_status='approved',published_at=now(),counselling_min_notice_minutes=1440 where id=$1", [institution]);
  // No weekly hours are required, including at midnight and late at night.
  const times = (await db.query<{ starts_at: string }>("select * from public.counselling_available_times($1, ((now() at time zone 'Asia/Kolkata')::date+2))", [institution])).rows;
  assert.equal(times.length, 24);
  const midnight = times[0].starts_at;
  await asUser(student);
  const instant = (await db.query<{ id: string }>("select public.book_video_counselling($1,null,'Ready now') as id", [institution])).rows[0].id;
  const instantState = (await db.query<{ minutes: number; recent: boolean }>("select duration_minutes as minutes, starts_at>now()-interval '1 minute' as recent from public.counselling_appointments where id=$1", [instant])).rows[0];
  assert.equal(instantState.minutes, 60);
  assert.equal(instantState.recent, true);
  await assert.rejects(db.query("select public.book_video_counselling($1,null,'')", [institution]), /overlaps/);
  await db.query("select public.book_video_counselling($1,$2,'Midnight')", [institution, midnight]);
  assert.equal((await db.query("select * from public.counselling_available_times($1, ((now() at time zone 'Asia/Kolkata')::date+2))", [institution])).rows.length, 23);
  await asUser("");
  await assert.rejects(db.query("select public.book_video_counselling($1,null,'')", [institution]), /student account/);
  await db.exec("reset role");
  await db.query("update public.counselling_appointments set status='completed' where id=$1", [instant]);
  await db.query("insert into public.institution_counselling_blocks(institution_id,starts_at,ends_at) values($1,now()-interval '1 minute',now()+interval '1 hour')", [institution]);
  await asUser(student);
  await assert.rejects(db.query("select public.book_video_counselling($1,null,'')", [institution]), /blocked/);

  await db.exec("reset role");
  const studentAppointment = "80000000-0000-4000-8000-000000000006";
  await db.query("insert into public.counselling_appointments(id,institution_id,student_id,starts_at,ends_at,room_name) values($1,$2,$3,now()+interval '4 days',now()+interval '97 hours','student-start-test')", [studentAppointment,institution,student]);
  await db.query("insert into public.web_push_subscriptions(user_id,endpoint,p256dh,auth) values($1,'https://fcm.googleapis.com/host','key','auth')", [owner]);
  await asUser(stranger);
  await assert.rejects(db.query("select public.start_video_counselling($1)", [studentAppointment]), /Only the booked/);
  await asUser("");
  await assert.rejects(db.query("select public.start_video_counselling($1)", [studentAppointment]), /Only the booked/);
  await asUser(student);
  const studentNotice = (await db.query<{ id: string }>("select public.start_video_counselling($1) as id", [studentAppointment])).rows[0].id;
  await assert.rejects(db.query("select public.extend_video_counselling($1)", [studentAppointment]), /Only the session host/);
  await asUser(owner);
  assert.equal((await db.query<{ id: string }>("select public.start_video_counselling($1) as id", [studentAppointment])).rows[0].id, studentNotice);
  await db.exec("reset role");
  const started = (await db.query<{ minutes: number; late: boolean }>("select extract(epoch from (live_ends_at-meeting_started_at))/60 as minutes,meeting_started_at>ends_at as late from public.counselling_appointments where id=$1", [studentAppointment])).rows[0];
  assert.equal(Number(started.minutes),60);
  assert.equal(started.late,false);
  const notices = (await db.query<{ user_id: string }>("select user_id from public.notifications where related_entity_id=$1 and notification_type='counselling_started'", [studentAppointment])).rows;
  assert.deepEqual(notices.map(row=>row.user_id),[owner]);
  assert.equal((await db.query("select * from public.claim_counselling_start_emails($1)", [studentNotice])).rows.length,1);
  assert.equal((await db.query("select * from public.claim_counselling_push($1)", [studentNotice])).rows.length,1);
  await db.query("update public.counselling_appointments set status='completed',meeting_ended_at=now() where id=$1", [studentAppointment]);
  await asUser(student);
  await assert.rejects(db.query("select public.start_video_counselling($1)", [studentAppointment]), /no longer available/);
  await assert.rejects(db.query("select public.manage_video_counselling($1,'reschedule',now()+interval '3 days')", [studentAppointment]), /no longer available/);
  await asUser(owner);
  await assert.rejects(db.query("select public.start_video_counselling($1)", [studentAppointment]), /no longer available/);
  await assert.rejects(db.query("select public.extend_video_counselling($1)", [studentAppointment]), /Start the session/);
  await db.exec("reset role");
  await assert.rejects(db.query("update public.counselling_appointments set status='confirmed' where id=$1", [studentAppointment]), /ended permanently/);
  await assert.rejects(db.query("update public.counselling_appointments set meeting_ended_at=null where id=$1", [studentAppointment]), /ended permanently/);
  await assert.rejects(db.query("update public.counselling_appointments set live_ends_at=now()+interval '1 hour' where id=$1", [studentAppointment]), /ended permanently/);
  await assert.rejects(db.query("update public.counselling_appointments set room_name='reopened' where id=$1", [studentAppointment]), /ended permanently/);
  await asUser(student);
  const fresh = (await db.query<{ id: string }>("select public.book_video_counselling($1,$2,'New session request') as id", [institution,times[2].starts_at])).rows[0].id;
  assert.notEqual(fresh,studentAppointment);
  await db.query("select public.start_video_counselling($1)", [fresh]);
  const freshState = (await db.query<{ status: string; room_name: string }>("select status,room_name from public.counselling_appointments where id=$1", [fresh])).rows[0];
  assert.equal(freshState.status,"confirmed");
  assert.notEqual(freshState.room_name,"student-start-test");

  await db.exec("reset role");
  const expired = "80000000-0000-4000-8000-000000000007";
  await db.query("insert into public.counselling_appointments(id,institution_id,student_id,starts_at,ends_at,room_name) values($1,$2,$3,now()-interval '8 days',now()-interval '191 hours','expired-test')", [expired,institution,student]);
  for (const participant of [student,owner]) {
    await asUser(participant);
    await assert.rejects(db.query("select public.start_video_counselling($1)", [expired]), /expired/);
  }
  await db.exec("reset role");
  await assert.rejects(db.query("update public.counselling_appointments set starts_at=now(),ends_at=now()+interval '1 hour' where id=$1", [expired]), /expired/);
  const expiredLive = "80000000-0000-4000-8000-000000000008";
  await db.query("insert into public.counselling_appointments(id,institution_id,student_id,starts_at,ends_at,room_name,meeting_started_at,live_ends_at) values($1,$2,$3,now()-interval '7 days',now()-interval '167 hours','expired-live-test',now()-interval '61 minutes',now()-interval '1 minute')", [expiredLive,institution,student]);
  await asUser(owner);
  await assert.rejects(db.query("select public.extend_video_counselling($1)", [expiredLive]), /expired/);
  await assert.rejects(db.query("select public.start_video_counselling($1)", [expiredLive]), /expired/);

}
