begin;

-- All universities accept bookings around the clock. Explicit blocks and
-- existing reservations still protect unavailable times and prevent overlaps.
create or replace function public.counselling_available_times(institution uuid, requested_date date)
returns table(starts_at timestamptz) language sql stable security definer set search_path='' as $$
 select slots.starts_at from public.institutions i
 cross join lateral generate_series(
 requested_date::timestamp at time zone i.counselling_timezone,
 (requested_date::timestamp+interval '23 hours') at time zone i.counselling_timezone,
 interval '60 minutes') slots(starts_at)
 where i.id=institution
 and public.is_public(institution)
 and slots.starts_at>now()
 and slots.starts_at<=now()+make_interval(days=>i.counselling_max_advance_days)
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
 if length(coalesce(notes,''))>2000 then raise exception 'Invalid appointment details.'; end if;
 select counselling_timezone into tz from public.institutions where id=institution for update;
 if not found then raise exception 'University not found.'; end if;
 if requested_start is null then
   requested_start:=now();
   if not public.is_public(institution) then raise exception 'This university is not open for bookings.'; end if;
   if exists(select 1 from public.institution_counselling_blocks x where x.institution_id=institution
     and tstzrange(x.starts_at,x.ends_at,'[)') && tstzrange(requested_start,requested_start+interval '60 minutes','[)')) then
     raise exception 'The university has blocked this time. Please choose another time.';
   end if;
 elsif not exists(select 1 from public.counselling_available_times(institution,(requested_start at time zone tz)::date) t where t.starts_at=requested_start) then raise exception 'No counselling slots are available at this time.'; end if;
 insert into public.counselling_appointments(institution_id,student_id,starts_at,ends_at,student_notes,room_name)
 values(institution,auth.uid(),requested_start,requested_start+interval '60 minutes',coalesce(notes,''),'guxpo-'||replace(gen_random_uuid()::text,'-','')) returning id into appt;
 return appt;
exception when exclusion_violation then
 raise exception 'This time overlaps an existing appointment. Please choose another time.';
end $$;

notify pgrst, 'reload schema';
commit;
