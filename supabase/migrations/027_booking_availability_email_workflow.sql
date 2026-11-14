begin;

-- Return only institution-published times with enough remaining capacity and
-- no overlap with this student's active bookings. Dates are interpreted in IST.
create or replace function public.available_counselling_slots(institution uuid, requested_date date)
returns table(id uuid, starts_at timestamptz, ends_at timestamptz, remaining integer)
language sql stable security definer set search_path=''
as $$
  select s.id,s.starts_at,s.ends_at,
    greatest(s.capacity-count(b.id)::integer,0) as remaining
  from public.counselling_slots s
  left join public.counselling_bookings b on b.slot_id=s.id
    and b.status in ('pending','confirmed','reschedule_requested')
  where s.institution_id=institution and s.status='open'
    and s.starts_at >= (requested_date::timestamp at time zone 'Asia/Kolkata')
    and s.starts_at < ((requested_date+1)::timestamp at time zone 'Asia/Kolkata')
    and s.starts_at>now() and s.ends_at=s.starts_at+interval '60 minutes'
    and public.is_public(s.institution_id)
  group by s.id
  having count(b.id)<s.capacity and not exists (
    select 1 from public.counselling_bookings own
    where own.student_id=auth.uid() and own.status in ('pending','confirmed','reschedule_requested')
      and tstzrange(own.starts_at,own.ends_at,'[)') && tstzrange(s.starts_at,s.ends_at,'[)')
  ) order by s.starts_at
$$;

create or replace function public.available_campus_visit_slots(institution uuid, requested_date date)
returns table(id uuid, starts_at timestamptz, ends_at timestamptz, remaining integer)
language sql stable security definer set search_path=''
as $$
  select s.id,s.starts_at,s.ends_at,
    greatest(s.capacity-coalesce(sum(b.visitor_count),0)::integer,0) as remaining
  from public.campus_visit_slots s
  left join public.campus_visit_bookings b on b.slot_id=s.id
    and b.status in ('pending','confirmed','reschedule_requested')
  where s.institution_id=institution and s.status='open'
    and s.starts_at >= (requested_date::timestamp at time zone 'Asia/Kolkata')
    and s.starts_at < ((requested_date+1)::timestamp at time zone 'Asia/Kolkata')
    and s.starts_at>now() and public.is_public(s.institution_id)
  group by s.id
  having coalesce(sum(b.visitor_count),0)<s.capacity and not exists (
    select 1 from public.campus_visit_bookings own
    join public.campus_visit_slots own_slot on own_slot.id=own.slot_id
    where own.student_id=auth.uid() and own.status in ('pending','confirmed','reschedule_requested')
      and tstzrange(own_slot.starts_at,own_slot.ends_at,'[)') && tstzrange(s.starts_at,s.ends_at,'[)')
  ) order by s.starts_at
$$;
revoke all on function public.available_counselling_slots(uuid,date),public.available_campus_visit_slots(uuid,date) from public,anon;
grant execute on function public.available_counselling_slots(uuid,date),public.available_campus_visit_slots(uuid,date) to authenticated;

-- A visit request must consume a slot the institution has already published.
create or replace function public.request_campus_visit(institution uuid, requested_starts_at timestamptz, visitors integer, notes text default '')
returns uuid language plpgsql security definer set search_path=''
as $$
declare slot_id uuid;
begin
  select s.id into slot_id from public.campus_visit_slots s
  where s.institution_id=institution and s.starts_at=requested_starts_at and s.status='open' and s.starts_at>now()
  for update;
  if slot_id is null then raise exception 'This time is not published by the university. Choose an available time.'; end if;
  return public.book_slot('visit',slot_id,notes,visitors);
end
$$;

-- Transactional email queue. These messages are independent of notification preferences.
create or replace function public.queue_transactional_email(recipients text[], mail_subject text, mail_body text)
returns void language plpgsql security definer set search_path=''
as $$
begin
  insert into public.email_outbox(notification_id,recipient,subject,body)
  select distinct null::uuid,lower(trim(address)),mail_subject,mail_body
  from unnest(coalesce(recipients,'{}'::text[])) as items(address)
  where trim(address) ~ '^[^@[:space:]]+@[^@[:space:]]+[.][^@[:space:]]+$'
  on conflict do nothing;
end
$$;
revoke all on function public.queue_transactional_email(text[],text,text) from public,anon,authenticated;

create or replace function public.notify_user(u uuid, title text, body text, kind text, entity uuid default null)
returns void language plpgsql security definer set search_path=''
as $$
declare n uuid;
begin
  insert into public.notifications(user_id,title,message,notification_type,related_entity_id)
  values(u,title,body,kind,entity) returning id into n;
  if kind <> 'booking' then
    insert into public.email_outbox(notification_id,recipient,subject,body)
    select n,a.email,title,body from auth.users a join public.profiles p on p.id=a.id
    where a.id=u and p.email_notifications;
  end if;
end
$$;

create or replace function public.email_booking_event()
returns trigger language plpgsql security definer set search_path=''
as $$
declare
  student_email text;
  owner_email text;
  official_email text;
  university_name text;
  event_title text;
  event_time text;
  event_kind text;
  changed boolean;
  appointment_start timestamptz;
begin
  select u.email into student_email from auth.users u where u.id=new.student_id;
  select i.name,i.official_email,u.email into university_name,official_email,owner_email
    from public.institutions i join auth.users u on u.id=i.owner_user_id where i.id=new.institution_id;
  if tg_table_name='counselling_bookings' then event_kind:='online counselling'; else event_kind:='campus visit'; end if;
  if tg_table_name='counselling_bookings' then appointment_start:=new.starts_at;
  else select starts_at into appointment_start from public.campus_visit_slots where id=new.slot_id; end if;
  event_time:=to_char(appointment_start at time zone 'Asia/Kolkata','DD Mon YYYY, HH12:MI AM')||' IST';
  changed:=tg_op='INSERT' or new.status is distinct from old.status or new.slot_id is distinct from old.slot_id;
  if not changed then return new; end if;
  if tg_op='INSERT' then
    event_title:='Booking request received: '||event_kind;
    perform public.queue_transactional_email(array[student_email,owner_email,official_email],event_title,
      'A student requested '||event_kind||' with '||university_name||' for '||event_time||'. The request is pending university confirmation. View the request in your GUXPO dashboard.');
  else
    event_title:='Booking update: '||event_kind||' ('||replace(new.status::text,'_',' ')||')';
    perform public.queue_transactional_email(array[student_email,owner_email,official_email],event_title,
      'The '||event_kind||' booking with '||university_name||' is now '||replace(new.status::text,'_',' ')||'. Scheduled time: '||event_time||'. View the latest details in your GUXPO dashboard.');
  end if;
  return new;
end
$$;
create trigger counselling_booking_transactional_email after insert or update on public.counselling_bookings for each row execute function public.email_booking_event();
create trigger campus_visit_booking_transactional_email after insert or update on public.campus_visit_bookings for each row execute function public.email_booking_event();

create or replace function public.email_saved_university()
returns trigger language plpgsql security definer set search_path=''
as $$
declare student_email text; owner_email text; official_email text; university_name text;
begin
  select email into student_email from auth.users where id=new.student_id;
  select i.name,i.official_email,u.email into university_name,official_email,owner_email
    from public.institutions i join auth.users u on u.id=i.owner_user_id where i.id=new.institution_id;
  perform public.queue_transactional_email(array[student_email,owner_email,official_email],
    'University saved: '||university_name,
    'A student saved '||university_name||' to their GUXPO account. View your dashboard for student activity.');
  return new;
end
$$;
create trigger saved_university_transactional_email after insert on public.saved_institutions for each row execute function public.email_saved_university();

-- University decision can confirm the requested time or move the booking to a
-- different open institution slot. Capacity and student conflicts are checked under lock.
drop function public.change_booking(text,uuid,text,text,text);
create function public.change_booking(kind text, booking uuid, decision text, response text default '', new_slot uuid default null)
returns void language plpgsql security definer set search_path=''
as $$
declare b record; target record; table_name text; slot_table text; manager boolean; slot_starts timestamptz; used integer;
cancel_hours integer;
begin
  if kind not in ('counselling','visit') or decision not in ('confirmed','rejected','cancelled','completed','no_show','reschedule_requested') or length(response)>2000 then raise exception 'Invalid request.'; end if;
  table_name:=case when kind='counselling' then 'counselling_bookings' else 'campus_visit_bookings' end;
  slot_table:=case when kind='counselling' then 'counselling_slots' else 'campus_visit_slots' end;
  execute format('select * from public.%I where id=$1 for update',table_name) into b using booking;
  if b.id is null then raise exception 'Booking not found.'; end if;
  manager:=public.can_manage(b.institution_id,'bookings');
  if auth.uid() is null or (b.student_id<>auth.uid() and not manager) then raise exception 'Access denied.'; end if;
  if b.status not in ('pending','confirmed','reschedule_requested') then raise exception 'This booking is already closed.'; end if;
  if not manager and (decision not in ('cancelled','reschedule_requested') or new_slot is not null) then raise exception 'Students can only cancel or request a reschedule.'; end if;
  if new_slot is not null then
    execute format('select * from public.%I where id=$1 and institution_id=$2 and status=''open'' and starts_at>now() for update',slot_table) into target using new_slot,b.institution_id;
    if target.id is null then raise exception 'Choose an open future time published by your institution.'; end if;
    if kind='counselling' and target.ends_at<>target.starts_at+interval '60 minutes' then raise exception 'Counselling sessions must be 60 minutes.'; end if;
    if kind='counselling' then
      select count(*) into used from public.counselling_bookings where slot_id=new_slot and id<>booking and status in ('pending','confirmed','reschedule_requested');
      if used>=target.capacity then raise exception 'That time has just been booked. Choose another.'; end if;
    else
      select coalesce(sum(visitor_count),0) into used from public.campus_visit_bookings where slot_id=new_slot and id<>booking and status in ('pending','confirmed','reschedule_requested');
      if used+b.visitor_count>target.capacity then raise exception 'That visit time no longer has enough capacity.'; end if;
    end if;
    if exists(select 1 from public.counselling_bookings x where kind='counselling' and x.student_id=b.student_id and x.id<>booking and x.status in ('pending','confirmed','reschedule_requested') and tstzrange(x.starts_at,x.ends_at,'[)') && tstzrange(target.starts_at,target.ends_at,'[)'))
      or exists(select 1 from public.campus_visit_bookings x join public.campus_visit_slots xs on xs.id=x.slot_id where kind='visit' and x.student_id=b.student_id and x.id<>booking and x.status in ('pending','confirmed','reschedule_requested') and tstzrange(xs.starts_at,xs.ends_at,'[)') && tstzrange(target.starts_at,target.ends_at,'[)')) then
      raise exception 'The student already has another booking at that time.';
    end if;
  end if;
  if kind='counselling' then select starts_at into slot_starts from public.counselling_slots where id=coalesce(new_slot,b.slot_id);
  else select starts_at into slot_starts from public.campus_visit_slots where id=coalesce(new_slot,b.slot_id); end if;
  if not manager then
    select cancellation_hours into cancel_hours from public.platform_settings where id;
    if slot_starts<now()+make_interval(hours=>cancel_hours) then raise exception 'Changes are closed for this booking. Contact the institution.'; end if;
  end if;
  if manager and decision in ('completed','no_show') and (slot_starts>now() or b.status<>'confirmed') then raise exception 'Only a confirmed session that has started can be completed.'; end if;
  if manager and decision='confirmed' and slot_starts<=now() then raise exception 'This slot has already started.'; end if;
  if kind='visit' and decision='no_show' then raise exception 'Invalid visit status.'; end if;
  if kind='counselling' then
    update public.counselling_bookings set slot_id=coalesce(new_slot,slot_id),starts_at=case when new_slot is null then starts_at else target.starts_at end,ends_at=case when new_slot is null then ends_at else target.ends_at end,staff_user_id=case when new_slot is null then staff_user_id else target.staff_user_id end,status=decision::public.booking_status,institution_response=case when manager then response else institution_response end,updated_at=now() where id=booking;
  else
    update public.campus_visit_bookings set slot_id=coalesce(new_slot,slot_id),status=decision::public.booking_status,institution_response=case when manager then response else institution_response end,updated_at=now() where id=booking;
  end if;
  perform public.notify_user(b.student_id,'Booking '||replace(decision,'_',' '),'Your '||kind||' booking was updated. View the latest details in your dashboard.','booking',booking);
  insert into public.audit_logs(actor_user_id,action,entity_type,entity_id) values(auth.uid(),decision,table_name,booking);
end
$$;
revoke all on function public.change_booking(text,uuid,text,text,uuid) from public,anon;
grant execute on function public.change_booking(text,uuid,text,text,uuid) to authenticated;

commit;
