begin;

create function public.add_weekly_campus_visit_slots(
  institution uuid,
  weekdays integer[],
  opens_at_local time,
  closes_at_local time,
  capacity integer default 10,
  weeks integer default 4
) returns integer
language plpgsql security definer set search_path=''
as $$
declare
  current_day date;
  slot_start timestamptz;
  slot_end timestamptz;
  inserted integer := 0;
  rows_inserted integer;
begin
  if auth.uid() is null or not public.can_manage(institution,'bookings') then
    raise exception 'Access denied.';
  end if;
  if weekdays is null or cardinality(weekdays)=0
    or array_position(weekdays,null) is not null
    or exists(select 1 from unnest(weekdays) as day_number(value) where value not between 1 and 7)
    or opens_at_local is null or closes_at_local is null
    or closes_at_local<=opens_at_local
    or capacity is null or capacity not between 1 and 200
    or weeks is null or weeks not between 1 and 8 then
    raise exception 'Choose weekdays, valid opening and closing times, capacity, and a repeat period.';
  end if;

  for current_day in
    select d::date
    from generate_series(
      (now() at time zone 'Asia/Kolkata')::date::timestamp,
      ((now() at time zone 'Asia/Kolkata')::date + (weeks*7-1))::timestamp,
      interval '1 day'
    ) as d
    where extract(isodow from d)::integer=any(weekdays)
  loop
    slot_start := (current_day + opens_at_local) at time zone 'Asia/Kolkata';
    slot_end := (current_day + closes_at_local) at time zone 'Asia/Kolkata';
    if slot_end<=now() then continue; end if;
    insert into public.campus_visit_slots(institution_id,starts_at,ends_at,capacity)
    values(institution,slot_start,slot_end,capacity)
    on conflict(institution_id,starts_at) do nothing;
    get diagnostics rows_inserted = row_count;
    inserted := inserted + rows_inserted;
  end loop;

  return inserted;
end
$$;

revoke all on function public.add_weekly_campus_visit_slots(uuid,integer[],time,time,integer,integer) from public,anon;
grant execute on function public.add_weekly_campus_visit_slots(uuid,integer[],time,time,integer,integer) to authenticated;

-- A campus-visit window remains available while it is open, even if its
-- opening time has already passed today.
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
    and s.ends_at>now() and public.is_public(s.institution_id)
  group by s.id
  having coalesce(sum(b.visitor_count),0)<s.capacity and not exists (
    select 1 from public.campus_visit_bookings own
    join public.campus_visit_slots own_slot on own_slot.id=own.slot_id
    where own.student_id=auth.uid() and own.status in ('pending','confirmed','reschedule_requested')
      and tstzrange(own_slot.starts_at,own_slot.ends_at,'[)') && tstzrange(s.starts_at,s.ends_at,'[)')
  ) order by s.starts_at
$$;

commit;
