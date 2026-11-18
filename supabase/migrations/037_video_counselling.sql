-- Counsellor-based video counselling. Existing campus-visit workflows are untouched.
alter table public.institutions
  add column if not exists counselling_timezone text not null default 'Asia/Kolkata',
  add column if not exists counselling_min_notice_minutes integer not null default 15 check (counselling_min_notice_minutes between 0 and 10080),
  add column if not exists counselling_max_advance_days integer not null default 180 check (counselling_max_advance_days between 1 and 730);

create table public.counsellors (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions on delete cascade,
  user_id uuid not null references public.profiles on delete restrict,
  full_name text not null check (length(trim(full_name)) between 2 and 120),
  photo_url text,
  email text not null,
  phone text not null default '',
  designation text not null default '',
  department text not null default '',
  specialization text not null default '',
  status text not null default 'active' check (status in ('active','inactive')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(institution_id,user_id)
);

create table public.counsellor_working_hours (
  id uuid primary key default gen_random_uuid(),
  counsellor_id uuid not null references public.counsellors on delete cascade,
  weekday smallint not null check (weekday between 0 and 6),
  starts_at time not null,
  ends_at time not null,
  break_starts_at time,
  break_ends_at time,
  timezone text not null default 'Asia/Kolkata',
  check (ends_at > starts_at),
  check ((break_starts_at is null and break_ends_at is null) or
    (break_starts_at is not null and break_ends_at is not null and break_ends_at > break_starts_at and break_starts_at >= starts_at and break_ends_at <= ends_at)),
  unique(counsellor_id,weekday)
);

create table public.counselling_exceptions (
  id uuid primary key default gen_random_uuid(),
  counsellor_id uuid not null references public.counsellors on delete cascade,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  reason text not null default '',
  check (ends_at > starts_at)
);

create table public.counselling_holidays (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions on delete cascade,
  holiday_date date not null,
  reason text not null default '',
  unique(institution_id,holiday_date)
);
alter table public.counselling_holidays enable row level security;
revoke all on public.counselling_holidays from anon,authenticated;
grant select on public.counselling_holidays to authenticated;
create policy counselling_holidays_read on public.counselling_holidays for select to authenticated using (public.is_admin() or public.can_manage(institution_id,'staff'));

create table public.counselling_appointments (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions on delete cascade,
  student_id uuid not null references public.profiles on delete cascade,
  counsellor_id uuid not null references public.counsellors on delete restrict,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  duration_minutes smallint not null default 60 check (duration_minutes in (60,75,90,105,120,135,150,165,180)),
  status text not null default 'confirmed' check (status in ('confirmed','cancelled','completed','no_show')),
  student_notes text not null default '' check (length(student_notes) <= 2000),
  room_name text not null unique,
  meeting_started_at timestamptz,
  meeting_ended_at timestamptz,
  student_attended boolean not null default false,
  counsellor_attended boolean not null default false,
  rescheduled_from uuid references public.counselling_appointments,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_at = starts_at + make_interval(mins => duration_minutes)),
  check (ends_at > starts_at)
);

create extension if not exists btree_gist;
alter table public.counselling_appointments
  add constraint counselling_counsellor_no_overlap
    exclude using gist (counsellor_id with =, tstzrange(starts_at,ends_at,'[)') with &&) where (status='confirmed'),
  add constraint counselling_student_no_overlap
    exclude using gist (student_id with =, tstzrange(starts_at,ends_at,'[)') with &&) where (status='confirmed');

create table public.counselling_reminder_deliveries (
  id uuid primary key default gen_random_uuid(),
  appointment_id uuid not null references public.counselling_appointments on delete cascade,
  recipient_user_id uuid not null references public.profiles on delete cascade,
  reminder_kind text not null check (reminder_kind in ('confirmation','ten_minute')),
  channel text not null check (channel in ('email','in_app')),
  status text not null default 'pending' check (status in ('pending','processing','sent','failed')),
  attempts integer not null default 0,
  available_at timestamptz not null default now(),
  locked_until timestamptz,
  sent_at timestamptz,
  last_error text,
  unique(appointment_id,recipient_user_id,reminder_kind,channel)
);

create table public.counselling_feedback (
  id uuid primary key default gen_random_uuid(),
  appointment_id uuid not null unique references public.counselling_appointments on delete cascade,
  student_id uuid not null references public.profiles on delete cascade,
  rating smallint not null check (rating between 1 and 5),
  comments text not null default '' check (length(comments) <= 2000),
  created_at timestamptz not null default now()
);
create table public.counselling_notification_events (
  appointment_id uuid not null references public.counselling_appointments on delete cascade,
  user_id uuid not null references public.profiles on delete cascade,
  notification_type text not null,
  created_at timestamptz not null default now(),
  primary key(appointment_id,user_id,notification_type)
);
alter table public.counselling_notification_events enable row level security;
revoke all on public.counselling_notification_events from anon,authenticated;

create index counsellors_institution_status on public.counsellors(institution_id,status);
create index counselling_hours_lookup on public.counsellor_working_hours(counsellor_id,weekday);
create index counselling_exceptions_range on public.counselling_exceptions using gist(counsellor_id, tstzrange(starts_at,ends_at,'[)'));
create index counselling_appointments_student on public.counselling_appointments(student_id,starts_at desc);
create index counselling_appointments_counsellor on public.counselling_appointments(counsellor_id,starts_at desc);
create index counselling_appointments_institution on public.counselling_appointments(institution_id,starts_at desc);
create index counselling_reminders_due on public.counselling_reminder_deliveries(available_at) where status in ('pending','failed');

alter table public.counsellors enable row level security;
alter table public.counsellor_working_hours enable row level security;
alter table public.counselling_exceptions enable row level security;
alter table public.counselling_appointments enable row level security;
alter table public.counselling_reminder_deliveries enable row level security;
alter table public.counselling_feedback enable row level security;
revoke all on public.counsellors,public.counsellor_working_hours,public.counselling_exceptions,public.counselling_appointments,public.counselling_reminder_deliveries,public.counselling_feedback from anon,authenticated;
grant select on public.counsellors,public.counsellor_working_hours to authenticated;
grant select on public.counselling_exceptions to authenticated;
grant select on public.counselling_appointments,public.counselling_feedback to authenticated;

create policy counsellors_read on public.counsellors for select to authenticated using (
  public.is_admin() or public.can_manage(institution_id,'staff') or public.can_manage(institution_id,'bookings') or user_id=auth.uid()
);
create policy counselling_hours_read on public.counsellor_working_hours for select to authenticated using (
  exists(select 1 from public.counsellors c where c.id=counsellor_id and
    (public.is_admin() or public.can_manage(c.institution_id,'staff') or public.can_manage(c.institution_id,'bookings') or c.user_id=auth.uid()))
);
create policy counselling_exceptions_read on public.counselling_exceptions for select to authenticated using (
  exists(select 1 from public.counsellors c where c.id=counsellor_id and
    (public.is_admin() or public.can_manage(c.institution_id,'staff') or public.can_manage(c.institution_id,'bookings') or c.user_id=auth.uid()))
);
create policy counselling_appointments_read on public.counselling_appointments for select to authenticated using (
  student_id=auth.uid() or public.is_admin() or public.can_manage(institution_id,'bookings') or
  exists(select 1 from public.counsellors c where c.id=counsellor_id and c.user_id=auth.uid())
);
create policy counselling_feedback_read on public.counselling_feedback for select to authenticated using (
  student_id=auth.uid() or exists(select 1 from public.counselling_appointments a where a.id=appointment_id and (public.is_admin() or public.can_manage(a.institution_id,'bookings')))
);
create policy counsellor_assigned_student_read on public.profiles for select to authenticated using (
  exists(select 1 from public.counselling_appointments a join public.counsellors c on c.id=a.counsellor_id
    where a.student_id=profiles.id and a.status='confirmed' and c.user_id=auth.uid())
);

-- A single transaction locks one eligible counsellor before inserting, while the
-- exclusion constraints remain the final guard against concurrent double booking.
create or replace function public.book_video_counselling(
  institution uuid, requested_start timestamptz, notes text default ''
) returns uuid language plpgsql security definer set search_path='' as $$
declare chosen public.counsellors%rowtype; appt uuid; local_start timestamp; work public.counsellor_working_hours%rowtype; min_notice integer; max_advance integer; eligible boolean:=false;
begin
  if auth.uid() is null or not exists(select 1 from public.profiles p where p.id=auth.uid() and p.role='student') then raise exception 'A student account is required.'; end if;
  select counselling_min_notice_minutes,counselling_max_advance_days into min_notice,max_advance from public.institutions where id=institution;
  if not found then raise exception 'University not found.'; end if;
  if not public.is_public(institution) then raise exception 'This university is not currently available for counselling bookings.'; end if;
  if requested_start <= now()+make_interval(mins=>min_notice) or requested_start > now()+make_interval(days=>max_advance) or length(coalesce(notes,''))>2000 then raise exception 'Choose an appointment within the university booking window.'; end if;
  if exists(select 1 from public.counselling_holidays where institution_id=institution and holiday_date=(requested_start at time zone (select counselling_timezone from public.institutions where id=institution))::date) then raise exception 'No counselling slots are available on this date. Please select another date.'; end if;
  if exists(select 1 from public.counselling_appointments a where a.student_id=auth.uid() and a.status='confirmed' and tstzrange(a.starts_at,a.ends_at,'[)') && tstzrange(requested_start,requested_start+interval '60 minutes','[)')) then raise exception 'You already have an appointment at this time.'; end if;
  for chosen in
    select c.* from public.counsellors c where c.institution_id=institution and c.status='active'
      and exists(select 1 from public.institution_staff s where s.user_id=c.user_id and s.institution_id=c.institution_id and s.status='active')
      and not exists(select 1 from public.counselling_appointments a where a.counsellor_id=c.id and a.status='confirmed' and tstzrange(a.starts_at,a.ends_at,'[)') && tstzrange(requested_start,requested_start+interval '60 minutes','[)'))
    order by (select count(*) from public.counselling_appointments a where a.counsellor_id=c.id and a.status='confirmed' and a.starts_at >= date_trunc('day',now())), c.created_at
    for update of c skip locked
  loop
    select h.* into work from public.counsellor_working_hours h where h.counsellor_id=chosen.id and h.weekday=extract(dow from requested_start at time zone h.timezone)::integer;
    if not found then continue; end if;
    local_start:=requested_start at time zone work.timezone;
    if local_start::time < work.starts_at or (local_start + interval '60 minutes')::time > work.ends_at then continue; end if;
    if work.break_starts_at is not null and local_start::time < work.break_ends_at and (local_start + interval '60 minutes')::time > work.break_starts_at then continue; end if;
    if exists(select 1 from public.counselling_exceptions e where e.counsellor_id=chosen.id and tstzrange(e.starts_at,e.ends_at,'[)') && tstzrange(requested_start,requested_start+interval '60 minutes','[)')) then continue; end if;
    eligible:=true;
    exit;
  end loop;
  if not eligible then raise exception 'No counselling slots are available on this date. Please select another date.'; end if;
  insert into public.counselling_appointments(institution_id,student_id,counsellor_id,starts_at,ends_at,student_notes,room_name)
  values(institution,auth.uid(),chosen.id,requested_start,requested_start+interval '60 minutes',coalesce(notes,''),'guxpo-'||replace(gen_random_uuid()::text,'-','')) returning id into appt;
  return appt;
end $$;
revoke all on function public.book_video_counselling(uuid,timestamptz,text) from public,anon;
grant execute on function public.book_video_counselling(uuid,timestamptz,text) to authenticated;

create or replace function public.counselling_available_times(institution uuid, requested_date date)
returns table(starts_at timestamptz) language sql stable security definer set search_path='' as $$
  select slots.starts_at from public.counsellors c
  join public.counsellor_working_hours h on h.counsellor_id=c.id
  cross join lateral generate_series(
    ((requested_date::timestamp + h.starts_at) at time zone h.timezone),
    ((requested_date::timestamp + h.ends_at - interval '60 minutes') at time zone h.timezone),
    interval '60 minutes') slots(starts_at)
  where c.institution_id=institution and c.status='active' and public.is_public(institution)
    and extract(dow from requested_date)::integer=h.weekday
    and exists(select 1 from public.institution_staff s where s.user_id=c.user_id and s.institution_id=c.institution_id and s.status='active')
    and slots.starts_at > now()+make_interval(mins=>(select counselling_min_notice_minutes from public.institutions i where i.id=institution))
    and requested_date <= ((now() at time zone (select counselling_timezone from public.institutions i where i.id=institution))::date + (select counselling_max_advance_days from public.institutions i where i.id=institution))
    and not exists(select 1 from public.counselling_holidays holiday where holiday.institution_id=institution and holiday.holiday_date=requested_date)
    and not (h.break_starts_at is not null and (slots.starts_at at time zone h.timezone)::time < h.break_ends_at and ((slots.starts_at+interval '60 minutes') at time zone h.timezone)::time > h.break_starts_at)
    and not exists(select 1 from public.counselling_exceptions e where e.counsellor_id=c.id and tstzrange(e.starts_at,e.ends_at,'[)') && tstzrange(slots.starts_at,slots.starts_at+interval '60 minutes','[)'))
    and not exists(select 1 from public.counselling_appointments a where a.counsellor_id=c.id and a.status='confirmed' and tstzrange(a.starts_at,a.ends_at,'[)') && tstzrange(slots.starts_at,slots.starts_at+interval '60 minutes','[)'))
  group by slots.starts_at having count(*)>0 order by slots.starts_at
$$;
revoke all on function public.counselling_available_times(uuid,date) from public,anon;
grant execute on function public.counselling_available_times(uuid,date) to authenticated;

create or replace function public.manage_video_counselling(
  appointment uuid, operation text, requested_start timestamptz default null
) returns uuid language plpgsql security definer set search_path='' as $$
declare current_row public.counselling_appointments%rowtype; next_id uuid;
begin
  select * into current_row from public.counselling_appointments where id=appointment for update;
  if not found or current_row.status<>'confirmed' then raise exception 'This appointment is no longer available to update.'; end if;
  if auth.uid()<>current_row.student_id and not exists(select 1 from public.counsellors c where c.id=current_row.counsellor_id and c.user_id=auth.uid()) and not public.can_manage(current_row.institution_id,'bookings') then
    raise exception 'You are not allowed to update this appointment.';
  end if;
  if current_row.starts_at <= now() then raise exception 'An appointment that has started cannot be changed.'; end if;
  if operation='cancel' then
    update public.counselling_appointments set status='cancelled',updated_at=now() where id=current_row.id;
    return current_row.id;
  elsif operation='reschedule' and auth.uid()=current_row.student_id and requested_start is not null then
    update public.counselling_appointments set status='cancelled',updated_at=now() where id=current_row.id;
    next_id:=public.book_video_counselling(current_row.institution_id,requested_start,current_row.student_notes);
    update public.counselling_appointments set rescheduled_from=current_row.id where id=next_id;
    return next_id;
  end if;
  raise exception 'Invalid appointment update.';
end $$;
revoke all on function public.manage_video_counselling(uuid,text,timestamptz) from public,anon;
grant execute on function public.manage_video_counselling(uuid,text,timestamptz) to authenticated;

create or replace function public.extend_video_counselling(appointment uuid)
returns smallint language plpgsql security definer set search_path='' as $$
declare current_row public.counselling_appointments%rowtype; next_duration smallint;
begin
  select * into current_row from public.counselling_appointments where id=appointment for update;
  if not found or current_row.status<>'confirmed' or current_row.meeting_started_at is null then raise exception 'Only an active counselling session can be extended.'; end if;
  if not exists(select 1 from public.counsellors c where c.id=current_row.counsellor_id and c.user_id=auth.uid()) then raise exception 'Only the assigned counsellor can extend this session.'; end if;
  if current_row.duration_minutes>=180 then raise exception 'This session has reached the maximum duration.'; end if;
  next_duration:=current_row.duration_minutes+15;
  update public.counselling_appointments set duration_minutes=next_duration,ends_at=starts_at+make_interval(mins=>next_duration),updated_at=now() where id=current_row.id;
  return next_duration;
end $$;
revoke all on function public.extend_video_counselling(uuid) from public,anon;
grant execute on function public.extend_video_counselling(uuid) to authenticated;

create or replace function public.reassign_video_counselling(appointment uuid, new_counsellor uuid)
returns void language plpgsql security definer set search_path='' as $$
declare current_row public.counselling_appointments%rowtype; target public.counsellors%rowtype; work public.counsellor_working_hours%rowtype; local_start timestamp;
begin
  select * into current_row from public.counselling_appointments where id=appointment for update;
  if not found or current_row.status<>'confirmed' or current_row.starts_at<=now() then raise exception 'Only future confirmed appointments can be reassigned.'; end if;
  if not public.can_manage(current_row.institution_id,'bookings') then raise exception 'You do not have permission to reassign counselling sessions.'; end if;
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
revoke all on function public.reassign_video_counselling(uuid,uuid) from public,anon;
grant execute on function public.reassign_video_counselling(uuid,uuid) to authenticated;

create or replace function public.submit_counselling_feedback(appointment uuid, rating smallint, comments text default '')
returns void language plpgsql security definer set search_path='' as $$
begin
  if auth.uid() is null or length(coalesce(comments,''))>2000 or rating not between 1 and 5 then raise exception 'Invalid feedback.'; end if;
  insert into public.counselling_feedback(appointment_id,student_id,rating,comments)
  select a.id,a.student_id,rating,coalesce(comments,'') from public.counselling_appointments a
  where a.id=appointment and a.student_id=auth.uid() and a.status='completed';
  if not found then raise exception 'Feedback is available after a completed session.'; end if;
end $$;
revoke all on function public.submit_counselling_feedback(uuid,smallint,text) from public,anon;
grant execute on function public.submit_counselling_feedback(uuid,smallint,text) to authenticated;

create or replace function public.mark_my_notifications_read(notification uuid default null)
returns integer language plpgsql security definer set search_path='' as $$
declare changed integer;
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  update public.notifications set read_at=coalesce(read_at,now())
  where user_id=auth.uid() and read_at is null and (notification is null or id=notification);
  get diagnostics changed=row_count;
  return changed;
end $$;
revoke all on function public.mark_my_notifications_read(uuid) from public,anon;
grant execute on function public.mark_my_notifications_read(uuid) to authenticated;

create or replace function public.admin_video_counselling_report(from_date date, to_date date)
returns table(institution_id uuid,institution_name text,counsellor_id uuid,counsellor_name text,total bigint,today bigint,upcoming bigint,completed bigint,cancelled bigint,no_show bigint)
language plpgsql stable security definer set search_path='' as $$
begin
  if not public.is_admin() then raise exception 'Administrator access required.'; end if;
  if from_date is null or to_date is null or to_date<from_date or to_date-from_date>366 then raise exception 'Choose a valid report period of up to 367 days.'; end if;
  return query
  select a.institution_id,i.name,a.counsellor_id,c.full_name,count(*)::bigint,
    count(*) filter(where (a.starts_at at time zone i.counselling_timezone)::date=current_date)::bigint,
    count(*) filter(where a.status='confirmed' and a.starts_at>now())::bigint,
    count(*) filter(where a.status='completed')::bigint,
    count(*) filter(where a.status='cancelled')::bigint,
    count(*) filter(where a.status='no_show')::bigint
  from public.counselling_appointments a
  join public.institutions i on i.id=a.institution_id
  join public.counsellors c on c.id=a.counsellor_id
  where (a.starts_at at time zone i.counselling_timezone)::date between from_date and to_date
  group by a.institution_id,i.name,a.counsellor_id,c.full_name
  order by i.name,c.full_name;
end $$;
revoke all on function public.admin_video_counselling_report(date,date) from public,anon,authenticated;
grant execute on function public.admin_video_counselling_report(date,date) to authenticated;

create or replace function public.queue_counselling_event() returns trigger language plpgsql security definer set search_path='' as $$
declare counsellor_name text; institution_name text; institution_timezone text; counsellor_user uuid; recipient uuid; event_type text; title text; body text; notification uuid;
begin
  select c.full_name,c.user_id,i.name,i.counselling_timezone into counsellor_name,counsellor_user,institution_name,institution_timezone from public.counsellors c join public.institutions i on i.id=c.institution_id where c.id=new.counsellor_id;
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
create trigger counselling_appointment_notifications after insert or update of status,counsellor_id on public.counselling_appointments for each row execute function public.queue_counselling_event();

create or replace function public.claim_counselling_reminders()
returns table(delivery_id uuid,appointment_id uuid,recipient_user_id uuid,reminder_kind text,recipient_email text,student_name text,university_name text,counsellor_name text,starts_at timestamptz,room_name text,timezone text)
language plpgsql security definer set search_path='' as $$
begin
  with due_appointments as (
    select a.id,a.student_id,c.user_id as counsellor_user
    from public.counselling_appointments a join public.counsellors c on c.id=a.counsellor_id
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
  join public.counsellors c on c.id=a.counsellor_id
  cross join lateral (values(a.student_id),(c.user_id)) participants(user_id)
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
  select cl.id,cl.appointment_id,cl.recipient_user_id,cl.reminder_kind,u.email,p.full_name,i.name,c.full_name,a.starts_at,a.room_name,i.counselling_timezone
  from claimed cl
  join public.counselling_appointments a on a.id=cl.appointment_id
  join public.counsellors c on c.id=a.counsellor_id
  join public.institutions i on i.id=a.institution_id
  join auth.users u on u.id=cl.recipient_user_id
  join public.profiles p on p.id=a.student_id;
end $$;
revoke all on function public.claim_counselling_reminders() from public,anon,authenticated;
grant execute on function public.claim_counselling_reminders() to service_role;
