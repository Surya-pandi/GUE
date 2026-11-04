begin;

create function public.add_weekly_counselling_slots(
  institution uuid,
  weekdays integer[],
  starts_at_local time,
  ends_at_local time,
  duration_minutes integer,
  weeks integer default 4
) returns integer
language plpgsql security definer set search_path='' as $$
declare
  staff uuid;
  current_day date;
  current_time time;
  slot_start timestamptz;
  inserted integer := 0;
begin
  if auth.uid() is null or not public.can_manage(institution,'bookings') then
    raise exception 'Access denied.';
  end if;
  if weekdays is null or cardinality(weekdays)=0
    or array_position(weekdays,null) is not null
    or exists(select 1 from unnest(weekdays) as day_number(value) where value not between 1 and 7)
    or starts_at_local is null or ends_at_local is null
    or ends_at_local <= starts_at_local
    or duration_minutes is null or duration_minutes not between 15 and 120
    or weeks is null or weeks not between 1 and 8 then
    raise exception 'Choose valid weekdays, hours, session length, and repeat period.';
  end if;

  staff := auth.uid();
  if not exists(select 1 from public.institutions where id=institution and owner_user_id=staff)
    and not exists(select 1 from public.institution_staff
      where institution_id=institution and user_id=staff and status='active'
        and 'bookings'=any(permissions)) then
    raise exception 'Choose an authorized representative.';
  end if;

  for current_day, current_time in
    select d::date, t::time
    from generate_series(
      (now() at time zone 'Asia/Kolkata')::date::timestamp,
      ((now() at time zone 'Asia/Kolkata')::date + (weeks*7-1))::timestamp,
      interval '1 day'
    ) as d
    cross join lateral generate_series(
      d::date + starts_at_local,
      d::date + ends_at_local - make_interval(mins=>duration_minutes),
      make_interval(mins=>duration_minutes)
    ) as t
    where extract(isodow from d)::integer=any(weekdays)
  loop
    slot_start := (current_day + current_time) at time zone 'Asia/Kolkata';
    if slot_start <= now() then continue; end if;
    begin
      insert into public.counselling_slots(
        institution_id,staff_user_id,starts_at,ends_at
      ) values(
        institution,staff,slot_start,
        slot_start + make_interval(mins=>duration_minutes)
      );
      inserted := inserted + 1;
    exception when exclusion_violation then
      -- Keep existing availability and bookings when the new hours overlap.
      null;
    end;
  end loop;
  return inserted;
end;
$$;

revoke all on function public.add_weekly_counselling_slots(uuid,integer[],time,time,integer,integer) from public,anon;
grant execute on function public.add_weekly_counselling_slots(uuid,integer[],time,time,integer,integer) to authenticated;

commit;
