begin;

alter table public.counselling_appointments add column live_ends_at timestamptz;

create table public.web_push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  endpoint text not null check(length(endpoint) <= 2048),
  p256dh text not null, auth text not null,
  unique(user_id, endpoint)
);
alter table public.web_push_subscriptions enable row level security;
revoke all on public.web_push_subscriptions from public, anon, authenticated;
grant select,insert,update,delete on public.web_push_subscriptions to authenticated;
create policy own_push_subscription on public.web_push_subscriptions to authenticated
  using(user_id=auth.uid()) with check(user_id=auth.uid());

create table public.counselling_push_outbox (
  id uuid primary key default gen_random_uuid(),
  notification_id uuid not null references public.notifications on delete cascade,
  subscription_id uuid not null references public.web_push_subscriptions on delete cascade,
  attempts integer not null default 0, available_at timestamptz not null default now(),
  locked_until timestamptz, sent_at timestamptz,
  unique(notification_id,subscription_id)
);
alter table public.counselling_push_outbox enable row level security;
revoke all on public.counselling_push_outbox from public,anon,authenticated;
grant all on public.web_push_subscriptions,public.counselling_push_outbox to service_role;

create function public.start_video_counselling(appointment uuid)
returns uuid language plpgsql security definer set search_path='' as $$
declare a public.counselling_appointments%rowtype; notice uuid;
begin
  select * into a from public.counselling_appointments where id=appointment for update;
  if not found or not public.can_host_video_counselling(appointment) then
    raise exception 'Only the assigned counsellor or university host can start this session.';
  end if;
  if a.status<>'confirmed' or a.meeting_ended_at is not null then raise exception 'This appointment is no longer available to start.'; end if;
  select id into notice from public.notifications where related_entity_id=a.id and user_id=a.student_id and notification_type='counselling_started' limit 1;
  if a.live_ends_at is not null then return notice; end if;
  update public.counselling_appointments set meeting_started_at=now(),live_ends_at=now()+make_interval(mins=>a.duration_minutes),updated_at=now() where id=a.id;
  insert into public.notifications(user_id,title,message,notification_type,related_entity_id)
    values(a.student_id,'Your counsellor has started the session','Your private video counselling room is ready. Join now.','counselling_started',a.id) returning id into notice;
  insert into public.email_outbox(notification_id,recipient,subject,body)
    select notice,u.email,'Your video counselling session is ready','Your counsellor has started your session. Open your private room to join now.'||E'\n\nhttps://guxpo.com/counselling/join/'||a.id::text
    from auth.users u join public.profiles p on p.id=u.id where u.id=a.student_id and p.email_notifications and u.email is not null;
  insert into public.counselling_push_outbox(notification_id,subscription_id)
    select notice,s.id from public.web_push_subscriptions s where s.user_id=a.student_id;
  return notice;
end $$;
revoke all on function public.start_video_counselling(uuid) from public,anon;
grant execute on function public.start_video_counselling(uuid) to authenticated;

create function public.claim_counselling_start_emails(notice uuid default null)
returns setof public.email_outbox language sql security definer set search_path='' as $$
  with picked as (
    select e.id from public.email_outbox e join public.notifications n on n.id=e.notification_id
    join public.counselling_appointments a on a.id=n.related_entity_id
    where n.notification_type='counselling_started' and (notice is null or n.id=notice)
      and a.status='confirmed' and a.live_ends_at+interval '15 minutes'>now()
      and e.sent_at is null and e.attempts<5 and e.available_at<=now() and (e.locked_until is null or e.locked_until<=now())
    order by e.available_at limit 20 for update of e skip locked
  ) update public.email_outbox e set attempts=e.attempts+1,locked_until=now()+interval '2 minutes'
    from picked where e.id=picked.id returning e.*;
$$;
revoke all on function public.claim_counselling_start_emails(uuid) from public,anon,authenticated;
grant execute on function public.claim_counselling_start_emails(uuid) to service_role;

create function public.claim_counselling_push(notice uuid default null)
returns table(id uuid,endpoint text,p256dh text,auth text,appointment_id uuid,subscription_id uuid)
language sql security definer set search_path='' as $$
  with picked as (
    select d.id from public.counselling_push_outbox d
    join public.notifications n on n.id=d.notification_id join public.counselling_appointments a on a.id=n.related_entity_id
    where (notice is null or n.id=notice) and a.status='confirmed' and a.live_ends_at+interval '15 minutes'>now()
    and d.sent_at is null and d.attempts<5 and d.available_at<=now() and (d.locked_until is null or d.locked_until<=now())
    order by d.available_at limit 50 for update of d skip locked
  ), claimed as (
    update public.counselling_push_outbox d set attempts=d.attempts+1,locked_until=now()+interval '2 minutes'
    from picked where d.id=picked.id returning d.*
  ) select d.id,s.endpoint,s.p256dh,s.auth,n.related_entity_id,s.id
    from claimed d join public.web_push_subscriptions s on s.id=d.subscription_id join public.notifications n on n.id=d.notification_id;
$$;
revoke all on function public.claim_counselling_push(uuid) from public,anon,authenticated;
grant execute on function public.claim_counselling_push(uuid) to service_role;

create or replace function public.extend_video_counselling(appointment uuid)
returns smallint language plpgsql security definer set search_path='' as $$
declare a public.counselling_appointments%rowtype; duration smallint;
begin
  select * into a from public.counselling_appointments where id=appointment for update;
  if not found or not public.can_host_video_counselling(appointment) then raise exception 'Only the session host can extend it.'; end if;
  if a.status<>'confirmed' or a.live_ends_at is null or a.meeting_ended_at is not null then raise exception 'Start the session before extending it.'; end if;
  duration:=round(extract(epoch from (a.live_ends_at-a.meeting_started_at))/60)::smallint;
  if duration>=180 then raise exception 'This session has reached the maximum duration.'; end if;
  duration:=duration+15;
  update public.counselling_appointments set live_ends_at=a.live_ends_at+interval '15 minutes',updated_at=now() where id=a.id;
  return duration;
end $$;

-- A running session must not be cancelled or rescheduled as a future booking.
create function public.protect_started_counselling() returns trigger language plpgsql set search_path='' as $$
begin
  if old.live_ends_at is not null and new.status='cancelled' then raise exception 'This session has started. Leave or end the video call instead.'; end if;
  if old.live_ends_at is not null and (new.counsellor_id is distinct from old.counsellor_id or new.starts_at is distinct from old.starts_at) then raise exception 'A running session cannot be reassigned or rescheduled.'; end if;
  return new;
end $$;
create trigger protect_started_counselling before update on public.counselling_appointments for each row execute function public.protect_started_counselling();

-- Leave session-start mail to the worker that checks whether the call is live.
create or replace function public.claim_emails() returns setof public.email_outbox language sql security definer set search_path='' as $$
 update public.email_outbox set locked_until=now()+interval '5 minutes',attempts=attempts+1
 where id in(select e.id from public.email_outbox e where e.sent_at is null and e.attempts<8 and e.available_at<=now() and (e.locked_until is null or e.locked_until<now())
 and not exists(select 1 from public.notifications n where n.id=e.notification_id and n.notification_type='counselling_started')
 order by e.created_at for update skip locked limit 20) returning *
$$;

notify pgrst, 'reload schema';
commit;
