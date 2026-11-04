begin;

create function public.request_campus_visit(
  institution uuid,
  requested_starts_at timestamptz,
  visitors integer,
  notes text default ''
) returns uuid
language plpgsql security definer set search_path='' as $$
declare
  slot_id uuid;
  session_end timestamptz;
begin
  if auth.uid() is null or not exists(
    select 1 from public.profiles where id=auth.uid() and role='student'
  ) then
    raise exception 'A student account is required.';
  end if;
  if requested_starts_at is null or requested_starts_at<=now()
    or visitors not between 1 and 10 or notes is null or length(notes)>2000 then
    raise exception 'Choose a future visit time, 1 to 10 visitors, and keep notes under 2000 characters.';
  end if;
  if not public.is_public(institution) then
    raise exception 'This university is unavailable.';
  end if;
  perform 1 from public.profiles where id=auth.uid() for update;
  session_end := requested_starts_at + interval '1 hour';
  if exists(
    select 1
    from public.campus_visit_bookings b
    join public.campus_visit_slots s on s.id=b.slot_id
    where b.student_id=auth.uid()
      and b.status in ('pending','confirmed','reschedule_requested')
      and tstzrange(s.starts_at,s.ends_at,'[)')
        && tstzrange(requested_starts_at,session_end,'[)')
  ) then
    raise exception 'You already have a campus visit at this time.';
  end if;

  insert into public.campus_visit_slots(
    institution_id,starts_at,ends_at,capacity,status
  ) values(
    institution,requested_starts_at,session_end,10,'open'
  ) on conflict(institution_id,starts_at) do nothing;

  select id into slot_id from public.campus_visit_slots
    where institution_id=institution and starts_at=requested_starts_at
    for update;
  if slot_id is null or not exists(
    select 1 from public.campus_visit_slots
      where id=slot_id and status='open'
  ) then
    raise exception 'This visit time is unavailable. Please choose another time.';
  end if;

  return public.book_slot('visit',slot_id,notes,visitors);
end;
$$;

revoke all on function public.request_campus_visit(uuid,timestamptz,integer,text) from public,anon;
grant execute on function public.request_campus_visit(uuid,timestamptz,integer,text) to authenticated;

commit;
