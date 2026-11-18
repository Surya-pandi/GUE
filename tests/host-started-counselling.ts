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
    insert into public.web_push_subscriptions(user_id,endpoint,p256dh,auth) values('${student}','https://fcm.googleapis.com/test','test-key','test-auth');`);
  const asUser = async (id: string) => { await db.exec("reset role; set role authenticated;"); await db.query("select set_config('request.jwt.claim.sub',$1,false)", [id]); };
  await asUser(student);
  await assert.rejects(db.query("select public.start_video_counselling($1)", [appointment]), /Only the assigned/);
  await asUser(stranger);
  await assert.rejects(db.query("select public.start_video_counselling($1)", [appointment]), /Only the assigned/);
  assert.equal((await db.query("select * from public.web_push_subscriptions")).rows.length, 0);
  await asUser(owner);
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
  await db.exec("update public.email_outbox set locked_until=null; update public.counselling_push_outbox set locked_until=null;");
  assert.equal((await db.query("select * from public.claim_counselling_start_emails($1)", [first])).rows.length, 0);
  assert.equal((await db.query("select * from public.claim_counselling_push($1)", [first])).rows.length, 0);
  await asUser(owner);
  await assert.rejects(db.query("select public.start_video_counselling($1)", [appointment]), /no longer available/);
}
