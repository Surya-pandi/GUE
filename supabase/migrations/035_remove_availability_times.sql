begin;

-- Clear all slot-backed appointments and availability, as requested.
-- Bookings must be deleted first because each booking references its slot.
delete from public.counselling_bookings;
delete from public.campus_visit_bookings;
delete from public.counselling_slots;
delete from public.campus_visit_slots;

create or replace function public.remove_availability_slot(
  institution uuid,
  slot uuid,
  kind text
) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  matched_slot uuid;
begin
  if auth.uid() is null or not public.can_manage(institution, 'bookings') then
    raise exception 'Access denied.';
  end if;

  if kind = 'counselling' then
    select s.id into matched_slot
    from public.counselling_slots s
    where s.id = slot and s.institution_id = institution
    for update;
    if matched_slot is null then raise exception 'Availability time not found.'; end if;
    if exists (select 1 from public.counselling_bookings b where b.slot_id = matched_slot) then
      raise exception 'This time has booking history and cannot be removed. Close it to stop new requests.';
    end if;
    delete from public.counselling_slots s where s.id = matched_slot;
  elsif kind = 'visit' then
    select s.id into matched_slot
    from public.campus_visit_slots s
    where s.id = slot and s.institution_id = institution
    for update;
    if matched_slot is null then raise exception 'Availability time not found.'; end if;
    if exists (select 1 from public.campus_visit_bookings b where b.slot_id = matched_slot) then
      raise exception 'This time has booking history and cannot be removed. Close it to stop new requests.';
    end if;
    delete from public.campus_visit_slots s where s.id = matched_slot;
  else
    raise exception 'Invalid availability type.';
  end if;
end
$$;

revoke all on function public.remove_availability_slot(uuid, uuid, text) from public, anon;
grant execute on function public.remove_availability_slot(uuid, uuid, text) to authenticated;

commit;
