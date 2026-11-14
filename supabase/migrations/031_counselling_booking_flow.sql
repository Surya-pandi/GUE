begin;

-- Restore counselling requests for a specific published 60-minute slot.
-- Campus visits keep using the separate request flow from migration 030.
create function public.request_counselling_slot(
  institution uuid,
  requested_starts_at timestamptz,
  notes text default ''
) returns uuid
language plpgsql security definer set search_path=''
as $$
declare slot_id uuid; slot_end timestamptz;
begin
  if auth.uid() is null
    or not exists(select 1 from public.profiles where id=auth.uid() and role='student') then
    raise exception 'A student account is required.';
  end if;
  if notes is null or length(notes)>2000 then raise exception 'Keep your question under 2000 characters.'; end if;
  if not public.is_public(institution) then raise exception 'This university is unavailable.'; end if;

  select s.id,s.ends_at into slot_id,slot_end
  from public.counselling_slots s
  where s.institution_id=institution
    and s.starts_at=requested_starts_at
    and s.status='open'
    and s.starts_at>now()
  for update;
  if slot_id is null then raise exception 'This counselling time is no longer available. Choose another.'; end if;
  if slot_end<>requested_starts_at+interval '60 minutes' then
    raise exception 'Counselling sessions must be exactly 60 minutes.';
  end if;

  return public.book_slot('counselling',slot_id,notes,1);
end
$$;
revoke all on function public.request_counselling_slot(uuid,timestamptz,text) from public,anon;
grant execute on function public.request_counselling_slot(uuid,timestamptz,text) to authenticated;

-- The existing change_booking function verifies student ownership or
-- institution booking permissions and queues email via the booking trigger.
revoke all on function public.change_booking(text,uuid,text,text,uuid) from public,anon,authenticated;
grant execute on function public.change_booking(text,uuid,text,text,uuid) to authenticated;

commit;
