-- Apply once in the connected Supabase project SQL Editor.
-- Includes migrations 039-041. Do not run if 039/040 have already been applied.
begin;

-- 039_institution_weekly_counselling_template.sql
create table public.institution_counselling_weekly_hours (
  institution_id uuid not null references public.institutions on delete cascade,
  weekday smallint not null check (weekday between 0 and 6),
  starts_at time not null,
  ends_at time not null,
  timezone text not null default 'Asia/Kolkata',
  primary key (institution_id, weekday),
  check (ends_at > starts_at)
);

alter table public.institution_counselling_weekly_hours enable row level security;
revoke all on public.institution_counselling_weekly_hours from public, anon, authenticated;
grant select on public.institution_counselling_weekly_hours to authenticated;
create policy institution_counselling_weekly_hours_read
  on public.institution_counselling_weekly_hours for select to authenticated
  using (public.can_manage(institution_id, 'bookings'));

-- Preserve a shared existing schedule as the university's default. Days whose
-- active counsellors do not all share the same hours are left unseeded.
with active_counsellors as (
  select c.institution_id, c.id
  from public.counsellors c
  join public.institution_staff s
    on s.institution_id = c.institution_id
   and s.user_id = c.user_id
   and s.status = 'active'
  where c.status = 'active'
), active_counts as (
  select institution_id, count(*) as counsellor_count
  from active_counsellors
  group by institution_id
), shared_hours as (
  select c.institution_id,
         h.weekday,
         min(h.starts_at) as starts_at,
         min(h.ends_at) as ends_at,
         min(h.timezone) as timezone,
         count(distinct c.id) as counsellor_count
  from active_counsellors c
  join public.counsellor_working_hours h on h.counsellor_id = c.id
  group by c.institution_id, h.weekday
  having min(h.starts_at) = max(h.starts_at)
     and min(h.ends_at) = max(h.ends_at)
     and min(h.timezone) = max(h.timezone)
)
insert into public.institution_counselling_weekly_hours
  (institution_id, weekday, starts_at, ends_at, timezone)
select h.institution_id, h.weekday, h.starts_at, h.ends_at, h.timezone
from shared_hours h
join active_counts c using (institution_id)
where h.counsellor_count = c.counsellor_count;

-- 040_optional_counsellor_assignment.sql
alter table public.counselling_appointments alter column counsellor_id drop not null;
alter table public.counselling_appointments add constraint counselling_university_no_overlap
 exclude using gist (institution_id with =, tstzrange(starts_at,ends_at,'[)') with &&)
 where (status='confirmed' and counsellor_id is null);
create table public.institution_counselling_blocks (
 id uuid primary key default gen_random_uuid(),
 institution_id uuid not null references public.institutions on delete cascade,
 starts_at timestamptz not null, ends_at timestamptz not null,
 reason text not null default '', check(ends_at>starts_at)
);
alter table public.institution_counselling_blocks enable row level security;
revoke all on public.institution_counselling_blocks from public,anon,authenticated;
grant select on public.institution_counselling_blocks to authenticated;
create policy university_blocks_read on public.institution_counselling_blocks for select to authenticated
 using(public.can_manage(institution_id,'bookings'));

create or replace function public.counselling_available_times(institution uuid, requested_date date)
returns table(starts_at timestamptz) language sql stable security definer set search_path='' as $$
 select slots.starts_at from public.institution_counselling_weekly_hours h
 join public.institutions i on i.id=h.institution_id
 cross join lateral generate_series(
 (requested_date+h.starts_at) at time zone h.timezone,
 (requested_date+h.ends_at-interval '60 minutes') at time zone h.timezone,
 interval '60 minutes') slots(starts_at)
 where h.institution_id=institution and h.weekday=extract(dow from requested_date)::integer
 and public.is_public(institution)
 and slots.starts_at>now()+make_interval(mins=>i.counselling_min_notice_minutes)
 and slots.starts_at<=now()+make_interval(days=>i.counselling_max_advance_days)
 and not exists(select 1 from public.counselling_holidays x where x.institution_id=institution and x.holiday_date=requested_date)
 and not exists(select 1 from public.institution_counselling_blocks x where x.institution_id=institution
 and tstzrange(x.starts_at,x.ends_at,'[)') && tstzrange(slots.starts_at,slots.starts_at+interval '60 minutes','[)'))
 and not exists(select 1 from public.counselling_appointments a where a.institution_id=institution and a.counsellor_id is null and a.status='confirmed'
 and tstzrange(a.starts_at,a.ends_at,'[)') && tstzrange(slots.starts_at,slots.starts_at+interval '60 minutes','[)'))
 order by slots.starts_at
$$;
create or replace function public.book_video_counselling(institution uuid, requested_start timestamptz, notes text default '')
returns uuid language plpgsql security definer set search_path='' as $$
declare appt uuid; tz text;
begin
 if auth.uid() is null or not exists(select 1 from public.profiles where id=auth.uid() and role='student') then raise exception 'A student account is required.'; end if;
 if requested_start is null or length(coalesce(notes,''))>2000 then raise exception 'Invalid appointment details.'; end if;
 select counselling_timezone into tz from public.institutions where id=institution for update;
 if not found then raise exception 'University not found.'; end if;
 if not exists(select 1 from public.counselling_available_times(institution,(requested_start at time zone tz)::date) t where t.starts_at=requested_start) then raise exception 'No counselling slots are available at this time.'; end if;
 insert into public.counselling_appointments(institution_id,student_id,starts_at,ends_at,student_notes,room_name)
 values(institution,auth.uid(),requested_start,requested_start+interval '60 minutes',coalesce(notes,''),'guxpo-'||replace(gen_random_uuid()::text,'-','')) returning id into appt;
 return appt;
end $$;
create or replace function public.reassign_video_counselling(appointment uuid, new_counsellor uuid)
returns void language plpgsql security definer set search_path='' as $$
declare current_row public.counselling_appointments%rowtype; target public.counsellors%rowtype; work public.counsellor_working_hours%rowtype; local_start timestamp;
begin
  select * into current_row from public.counselling_appointments where id=appointment for update;
  if not found or current_row.status<>'confirmed' or current_row.starts_at<=now() then raise exception 'Only future confirmed appointments can be reassigned.'; end if;
  if not public.can_manage(current_row.institution_id,'bookings') then raise exception 'You do not have permission to reassign counselling sessions.'; end if;
  if new_counsellor is null then
    update public.counselling_appointments set counsellor_id=null,updated_at=now() where id=current_row.id;
    return;
  end if;
  select * into target from public.counsellors where id=new_counsellor and institution_id=current_row.institution_id and status='active' for update;
  if not found or not exists(select 1 from public.institution_staff s where s.user_id=target.user_id and s.institution_id=target.institution_id and s.status='active') then raise exception 'Choose an active counsellor from the same university.'; end if;
  select * into work from public.counsellor_working_hours h where h.counsellor_id=target.id and h.weekday=extract(dow from current_row.starts_at at time zone h.timezone)::integer;
  if not found then raise exception 'The selected counsellor is not working at this appointment time.'; end if;
  local_start:=current_row.starts_at at time zone work.timezone;
  if local_start::time < work.starts_at or (current_row.ends_at at time zone work.timezone)::time > work.ends_at then raise exception 'The appointment is outside the selected counsellor’s working hours.'; end if;
  if work.break_starts_at is not null and local_start::time < work.break_ends_at and (current_row.ends_at at time zone work.timezone)::time > work.break_starts_at then raise exception 'The appointment overlaps the selected counsellor’s break.'; end if;
  if exists(select 1 from public.counselling_exceptions e where e.counsellor_id=target.id and tstzrange(e.starts_at,e.ends_at,'[)') && tstzrange(current_row.starts_at,current_row.ends_at,'[)')) then raise exception 'The selected counsellor is unavailable at this time.'; end if;
  update public.counselling_appointments set counsellor_id=target.id,updated_at=now() where id=current_row.id;
end $$;
create or replace function public.extend_video_counselling(appointment uuid)
returns smallint language plpgsql security definer set search_path='' as $$
declare current_row public.counselling_appointments%rowtype; next_duration smallint;
begin
  select * into current_row from public.counselling_appointments where id=appointment for update;
  if not found or current_row.status<>'confirmed' or current_row.meeting_started_at is null then raise exception 'Only an active counselling session can be extended.'; end if;
  if not exists(select 1 from public.counsellors c where c.id=current_row.counsellor_id and c.user_id=auth.uid()) and not (current_row.counsellor_id is null and public.can_manage(current_row.institution_id,'bookings')) then raise exception 'Only the session host can extend this session.'; end if;
  if current_row.duration_minutes>=180 then raise exception 'This session has reached the maximum duration.'; end if;
  next_duration:=current_row.duration_minutes+15;
  update public.counselling_appointments set duration_minutes=next_duration,ends_at=starts_at+make_interval(mins=>next_duration),updated_at=now() where id=current_row.id;
  return next_duration;
end $$;
create or replace function public.queue_counselling_event() returns trigger language plpgsql security definer set search_path='' as $$
declare counsellor_name text; institution_name text; institution_timezone text; counsellor_user uuid; recipient uuid; event_type text; title text; body text; notification uuid;
begin
  select coalesce(c.full_name,'University team'),coalesce(c.user_id,i.owner_user_id),i.name,i.counselling_timezone into counsellor_name,counsellor_user,institution_name,institution_timezone from public.institutions i left join public.counsellors c on c.id=new.counsellor_id where i.id=new.institution_id;
  if tg_op='INSERT' then event_type:='confirmation'; title:='Counselling appointment confirmed'; body:='Your appointment with '||coalesce(counsellor_name,'your counsellor')||' at '||coalesce(institution_name,'the university')||' is confirmed.';
  elsif old.counsellor_id is distinct from new.counsellor_id then event_type:='assigned'; title:='Counsellor assigned'; body:='Your appointment is assigned to '||coalesce(counsellor_name,'a counsellor')||' at '||coalesce(institution_name,'the university')||'.';
  elsif old.status is distinct from new.status then event_type:=new.status; title:='Counselling appointment '||replace(new.status,'_',' '); body:='The counselling appointment status is now '||replace(new.status,'_',' ')||'.';
  else return new; end if;
  foreach recipient in array array[new.student_id,counsellor_user] loop
    if recipient is not null then
      insert into public.notifications(user_id,title,message,notification_type,related_entity_id) values(recipient,title,body,'counselling_'||event_type,new.id) returning id into notification;
      if event_type='confirmation' then
        insert into public.counselling_reminder_deliveries(appointment_id,recipient_user_id,reminder_kind,channel,available_at)
          select new.id,recipient,'confirmation','email',now() from public.profiles p where p.id=recipient and p.email_notifications
          on conflict do nothing;
      else
        insert into public.email_outbox(notification_id,recipient,subject,body)
          select notification,u.email,title,body||E'\n\nAppointment time: '||to_char(new.starts_at at time zone coalesce(institution_timezone,'Asia/Kolkata'),'Dy, DD Mon YYYY HH12:MI AM')||' '||coalesce(institution_timezone,'Asia/Kolkata')||E'\nJoin your private session: https://guxpo.com/counselling/join/'||new.id::text
          from auth.users u join public.profiles p on p.id=u.id where u.id=recipient and p.email_notifications and u.email is not null
          on conflict(notification_id) do nothing;
      end if;
    end if;
  end loop;
  return new;
end $$;
create or replace function public.admin_video_counselling_report(from_date date, to_date date)
returns table(institution_id uuid,institution_name text,counsellor_id uuid,counsellor_name text,total bigint,today bigint,upcoming bigint,completed bigint,cancelled bigint,no_show bigint)
language plpgsql stable security definer set search_path='' as $$
begin
  if not public.is_admin() then raise exception 'Administrator access required.'; end if;
  if from_date is null or to_date is null or to_date<from_date or to_date-from_date>366 then raise exception 'Choose a valid report period of up to 367 days.'; end if;
  return query
  select a.institution_id,i.name,a.counsellor_id,coalesce(c.full_name,'University team'),count(*)::bigint,
    count(*) filter(where (a.starts_at at time zone i.counselling_timezone)::date=current_date)::bigint,
    count(*) filter(where a.status='confirmed' and a.starts_at>now())::bigint,
    count(*) filter(where a.status='completed')::bigint,
    count(*) filter(where a.status='cancelled')::bigint,
    count(*) filter(where a.status='no_show')::bigint
  from public.counselling_appointments a
  join public.institutions i on i.id=a.institution_id
  left join public.counsellors c on c.id=a.counsellor_id
  where (a.starts_at at time zone i.counselling_timezone)::date between from_date and to_date
  group by a.institution_id,i.name,a.counsellor_id,c.full_name
  order by i.name,c.full_name;
end $$;
create or replace function public.claim_counselling_reminders()
returns table(delivery_id uuid,appointment_id uuid,recipient_user_id uuid,reminder_kind text,recipient_email text,student_name text,university_name text,counsellor_name text,starts_at timestamptz,room_name text,timezone text)
language plpgsql security definer set search_path='' as $$
begin
  with due_appointments as (
    select a.id,a.student_id,coalesce(c.user_id,(select i.owner_user_id from public.institutions i where i.id=a.institution_id)) as counsellor_user
    from public.counselling_appointments a left join public.counsellors c on c.id=a.counsellor_id
    where a.status='confirmed' and a.starts_at>now()+interval '9 minutes' and a.starts_at<=now()+interval '11 minutes'
  ), recipients as (
    select d.id as appointment_id,r.user_id from due_appointments d cross join lateral (values(d.student_id),(d.counsellor_user)) r(user_id)
  ), inserted_events as (
    insert into public.counselling_notification_events as saved_event(appointment_id,user_id,notification_type)
    select r.appointment_id,r.user_id,'counselling_ten_minute' from recipients r
    on conflict do nothing returning saved_event.appointment_id,saved_event.user_id,saved_event.notification_type
  )
  insert into public.notifications(user_id,title,message,notification_type,related_entity_id)
  select e.user_id,'Video counselling starts soon','Your GUXPO counselling session starts in 10 minutes. Check your camera and microphone before joining.',e.notification_type,e.appointment_id
  from inserted_events e;

  insert into public.counselling_reminder_deliveries(appointment_id,recipient_user_id,reminder_kind,channel,available_at)
  select a.id,participants.user_id,'ten_minute','email',now()
  from public.counselling_appointments a
  left join public.counsellors c on c.id=a.counsellor_id
  cross join lateral (values(a.student_id),(coalesce(c.user_id,(select i.owner_user_id from public.institutions i where i.id=a.institution_id)))) participants(user_id)
  join public.profiles p on p.id=participants.user_id and p.email_notifications
  where a.status='confirmed' and a.starts_at>now()+interval '9 minutes' and a.starts_at<=now()+interval '11 minutes'
  on conflict do nothing;

  return query
  with picked as (
    select d.id from public.counselling_reminder_deliveries d
    where d.reminder_kind in ('confirmation','ten_minute') and d.channel='email'
      and d.attempts<5 and d.available_at<=now()
      and d.status in ('pending','failed','processing')
      and (d.locked_until is null or d.locked_until<=now())
      and exists(select 1 from public.counselling_appointments a where a.id=d.appointment_id and a.status='confirmed')
    order by d.available_at,d.id for update skip locked limit 100
  ), claimed as (
      update public.counselling_reminder_deliveries d
      set status='processing',attempts=d.attempts+1,locked_until=now()+interval '5 minutes'
      from picked where d.id=picked.id returning d.id,d.appointment_id,d.recipient_user_id,d.reminder_kind
  )
  select cl.id,cl.appointment_id,cl.recipient_user_id,cl.reminder_kind,u.email,p.full_name,i.name,coalesce(c.full_name,'University team'),a.starts_at,a.room_name,i.counselling_timezone
  from claimed cl
  join public.counselling_appointments a on a.id=cl.appointment_id
  left join public.counsellors c on c.id=a.counsellor_id
  join public.institutions i on i.id=a.institution_id
  join auth.users u on u.id=cl.recipient_user_id
  join public.profiles p on p.id=a.student_id;
end $$;

-- 041_counselling_host_permissions.sql
-- A single host policy shared by the page, token, end and extension handlers.
create or replace function public.can_host_video_counselling(appointment uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select auth.uid() is not null and exists (
   select 1 from public.counselling_appointments a
   where a.id=appointment and (
     (a.counsellor_id is null and public.can_manage(a.institution_id,'bookings'))
     or exists (
       select 1 from public.counsellors c
       join public.institution_staff s on s.institution_id=c.institution_id and s.user_id=c.user_id
       where c.id=a.counsellor_id and c.user_id=auth.uid()
         and c.status='active' and s.status='active'
     )
   )
 )
$$;
revoke all on function public.can_host_video_counselling(uuid) from public,anon;
grant execute on function public.can_host_video_counselling(uuid) to authenticated;

create or replace function public.extend_video_counselling(appointment uuid)
returns smallint language plpgsql security definer set search_path='' as $$
declare current_row public.counselling_appointments%rowtype; next_duration smallint;
begin
  select * into current_row from public.counselling_appointments where id=appointment for update;
  if not found or current_row.status<>'confirmed' or current_row.meeting_started_at is null then raise exception 'Only an active counselling session can be extended.'; end if;
  if not public.can_host_video_counselling(appointment) then raise exception 'Only the active session host can extend this session.'; end if;
  if current_row.duration_minutes>=180 then raise exception 'This session has reached the maximum duration.'; end if;
  next_duration:=current_row.duration_minutes+15;
  update public.counselling_appointments set duration_minutes=next_duration,ends_at=starts_at+make_interval(mins=>next_duration),updated_at=now() where id=current_row.id;
  return next_duration;
end $$;

create or replace function public.claim_counselling_reminders()
returns table(delivery_id uuid,appointment_id uuid,recipient_user_id uuid,reminder_kind text,recipient_email text,student_name text,university_name text,counsellor_name text,starts_at timestamptz,room_name text,timezone text)
language plpgsql security definer set search_path='' as $$
begin
  with due_appointments as (
    select a.id,a.student_id,coalesce(c.user_id,(select i.owner_user_id from public.institutions i where i.id=a.institution_id)) as counsellor_user
    from public.counselling_appointments a left join public.counsellors c on c.id=a.counsellor_id
    where a.status='confirmed' and a.starts_at>now()+interval '9 minutes' and a.starts_at<=now()+interval '11 minutes'
  ), recipients as (
    select d.id as appointment_id,r.user_id from due_appointments d cross join lateral (values(d.student_id),(d.counsellor_user)) r(user_id)
  ), inserted_events as (
    insert into public.counselling_notification_events as saved_event(appointment_id,user_id,notification_type)
    select r.appointment_id,r.user_id,'counselling_ten_minute' from recipients r
    on conflict do nothing returning saved_event.appointment_id,saved_event.user_id,saved_event.notification_type
  )
  insert into public.notifications(user_id,title,message,notification_type,related_entity_id)
  select e.user_id,'Video counselling starts soon','Your GUXPO counselling session starts in 10 minutes. Check your camera and microphone before joining.',e.notification_type,e.appointment_id
  from inserted_events e;

  insert into public.counselling_reminder_deliveries(appointment_id,recipient_user_id,reminder_kind,channel,available_at)
  select a.id,participants.user_id,'ten_minute','email',now()
  from public.counselling_appointments a
  left join public.counsellors c on c.id=a.counsellor_id
  cross join lateral (values(a.student_id),(coalesce(c.user_id,(select i.owner_user_id from public.institutions i where i.id=a.institution_id)))) participants(user_id)
  join public.profiles p on p.id=participants.user_id and p.email_notifications
  where a.status='confirmed' and a.starts_at>now()+interval '9 minutes' and a.starts_at<=now()+interval '11 minutes'
  on conflict do nothing;

  return query
  with picked as (
    select d.id from public.counselling_reminder_deliveries d
    where d.reminder_kind in ('confirmation','ten_minute') and d.channel='email'
      and d.attempts<5 and d.available_at<=now()
      and d.status in ('pending','failed','processing')
      and (d.locked_until is null or d.locked_until<=now())
      and exists(
        select 1 from public.counselling_appointments a
        join public.institutions i on i.id=a.institution_id
        left join public.counsellors c on c.id=a.counsellor_id
        join public.profiles recipient on recipient.id=d.recipient_user_id
        where a.id=d.appointment_id and a.status='confirmed' and recipient.email_notifications
          and d.recipient_user_id in (a.student_id,coalesce(c.user_id,i.owner_user_id))
      )
    order by d.available_at,d.id for update skip locked limit 100
  ), claimed as (
      update public.counselling_reminder_deliveries d
      set status='processing',attempts=d.attempts+1,locked_until=now()+interval '5 minutes'
      from picked where d.id=picked.id returning d.id,d.appointment_id,d.recipient_user_id,d.reminder_kind
  )
  select cl.id,cl.appointment_id,cl.recipient_user_id,cl.reminder_kind,u.email,p.full_name,i.name,coalesce(c.full_name,'University team'),a.starts_at,a.room_name,i.counselling_timezone
  from claimed cl
  join public.counselling_appointments a on a.id=cl.appointment_id
  left join public.counsellors c on c.id=a.counsellor_id
  join public.institutions i on i.id=a.institution_id
  join auth.users u on u.id=cl.recipient_user_id
  join public.profiles p on p.id=a.student_id;
end $$;

NOTIFY pgrst, 'reload schema';
commit;
