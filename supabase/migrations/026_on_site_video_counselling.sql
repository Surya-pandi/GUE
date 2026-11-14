begin;

-- New counselling availability is always one hour. Existing slots are preserved;
-- the booking and auto-booking RPCs below only accept one-hour slots.
create function public.enforce_counselling_slot_duration()
returns trigger language plpgsql set search_path=''
as $$
begin
  if (tg_op = 'INSERT'
      or new.starts_at is distinct from old.starts_at
      or new.ends_at is distinct from old.ends_at)
    and new.ends_at <> new.starts_at + interval '60 minutes' then
    raise exception 'Online counselling slots must be exactly 60 minutes.';
  end if;
  return new;
end
$$;
create trigger counselling_slots_one_hour
before insert or update of starts_at, ends_at on public.counselling_slots
for each row execute function public.enforce_counselling_slot_duration();

update public.counselling_slots slot
set status = 'closed'
where slot.status = 'open'
  and slot.ends_at <> slot.starts_at + interval '60 minutes'
  and not exists (
    select 1 from public.counselling_bookings booking
    where booking.slot_id = slot.id
      and booking.status in ('pending', 'confirmed', 'reschedule_requested')
  );

-- Enforce the same rule when a client calls the database RPC directly.
do $$
declare definition text;
begin
  definition := pg_get_functiondef('public.add_weekly_counselling_slots(uuid,integer[],time,time,integer,integer)'::regprocedure);
  if position('duration_minutes not between 15 and 120' in definition) = 0 then
    raise exception 'Weekly counselling function definition changed; update this migration.';
  end if;
  execute replace(definition,
    'duration_minutes not between 15 and 120',
    'duration_minutes is distinct from 60');

  definition := pg_get_functiondef('public.book_slot(text,uuid,text,integer)'::regprocedure);
  if position('if s.id is null or not public.is_public(s.institution_id)' in definition) = 0 then
    raise exception 'Booking function definition changed; update this migration.';
  end if;
  execute replace(definition,
    'if s.id is null or not public.is_public(s.institution_id)',
    'if s.id is null or (kind=''counselling'' and s.ends_at <> s.starts_at + interval ''60 minutes'') or not public.is_public(s.institution_id)');

  definition := pg_get_functiondef('public.auto_book_counselling(uuid,date,text)'::regprocedure);
  if position('where institution_id=institution and status=''open'' and starts_at>now()' in definition) = 0 then
    raise exception 'Automatic counselling function definition changed; update this migration.';
  end if;
  definition := replace(definition,
    'where institution_id=institution and status=''open'' and starts_at>now()',
    'where institution_id=institution and status=''open'' and starts_at>now() and ends_at=starts_at+interval ''60 minutes''');
  definition := replace(definition,
    'The university will add the video meeting link.',
    'Join the 60-minute video call from your counselling dashboard.');
  definition := replace(definition,
    'Add the video meeting link in your counselling dashboard.',
    'The 60-minute video call is ready in your counselling dashboard.');
  definition := replace(definition,
    'Add the video meeting link in your dashboard.',
    'The 60-minute video call is ready in your dashboard.');
  execute definition;

end
$$;

create or replace function public.change_booking(
  kind text, booking uuid, decision text, response text default '', meeting text default ''
) returns void language plpgsql security definer set search_path=''
as $$
declare
  booking_row record;
  table_name text;
  slot_starts timestamptz;
  cancellation_hours integer;
  manager boolean;
begin
  if kind not in ('counselling','visit')
    or decision not in ('confirmed','rejected','cancelled','completed','no_show','reschedule_requested')
    or length(response)>2000 then
    raise exception 'Invalid request.';
  end if;
  table_name := case when kind='counselling' then 'counselling_bookings' else 'campus_visit_bookings' end;
  execute format('select * from public.%I where id=$1 for update',table_name)
    into booking_row using booking;
  if booking_row.id is null then raise exception 'Booking not found.'; end if;
  manager := public.can_manage(booking_row.institution_id,'bookings');
  if auth.uid() is null or (booking_row.student_id<>auth.uid() and not manager) then
    raise exception 'Access denied.';
  end if;
  if booking_row.status not in ('pending','confirmed','reschedule_requested') then
    raise exception 'This booking is already closed.';
  end if;
  if kind='counselling' then
    select starts_at into slot_starts from public.counselling_slots where id=booking_row.slot_id;
  else
    select starts_at into slot_starts from public.campus_visit_slots where id=booking_row.slot_id;
  end if;
  if not manager then
    select settings.cancellation_hours into cancellation_hours
      from public.platform_settings settings where settings.id;
    if decision not in ('cancelled','reschedule_requested')
      or slot_starts < now()+make_interval(hours=>cancellation_hours) then
      raise exception 'Changes are closed for this booking. Contact the institution.';
    end if;
  elsif decision in ('completed','no_show')
    and (slot_starts>now() or booking_row.status<>'confirmed') then
    raise exception 'Only a confirmed session that has started can be completed.';
  elsif decision='confirmed' and slot_starts<=now() then
    raise exception 'This slot has already started.';
  end if;
  if kind='visit' and decision='no_show' then raise exception 'Invalid visit status.'; end if;
  execute format(
    'update public.%I set status=$1::public.booking_status,institution_response=case when $2 then $3 else institution_response end,updated_at=now() where id=$4',
    table_name
  ) using decision,manager,response,booking;
  perform public.notify_user(
    booking_row.student_id,
    'Booking '||replace(decision,'_',' '),
    'Your '||kind||' booking has been updated. View the details in your dashboard.',
    'booking',booking
  );
  if not manager then
    perform public.notify_user(
      (select owner_user_id from public.institutions where id=booking_row.institution_id),
      'Student booking update',
      'A student has cancelled or requested a different time. Review your dashboard.',
      'booking',booking
    );
  end if;
  insert into public.audit_logs(actor_user_id,action,entity_type,entity_id)
    values(auth.uid(),decision,table_name,booking);
end
$$;

alter table public.counselling_bookings
  drop column meeting_url,
  drop column meeting_provider;

create function public.can_join_counselling_topic(topic text)
returns boolean language plpgsql stable security definer set search_path=''
as $$
declare booking_id uuid;
begin
  if topic !~ '^counselling:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return false;
  end if;
  booking_id := substring(topic from '^counselling:([0-9a-f-]{36})$')::uuid;
  return exists (
    select 1 from public.counselling_bookings booking
    where booking.id = booking_id
      and booking.status = 'confirmed'
      and (auth.uid() = booking.student_id or auth.uid() = booking.staff_user_id)
      and now() >= booking.starts_at - interval '15 minutes'
      and now() < booking.starts_at + interval '60 minutes'
  );
exception when invalid_text_representation then
  return false;
end
$$;
revoke all on function public.can_join_counselling_topic(text) from public, anon;
grant execute on function public.can_join_counselling_topic(text) to authenticated;

-- In Supabase Realtime settings, disable public channel access so private room
-- authorization is enforced for every client joining these topics.
create policy counselling_room_broadcast_read
on realtime.messages for select to authenticated
using (
  extension = 'broadcast'
  and public.can_join_counselling_topic(realtime.topic())
);
create policy counselling_room_broadcast_write
on realtime.messages for insert to authenticated
with check (
  extension = 'broadcast'
  and public.can_join_counselling_topic(realtime.topic())
);

commit;
