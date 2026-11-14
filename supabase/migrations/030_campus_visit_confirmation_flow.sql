begin;

-- Student requests are enabled for campus visits only. Counselling actions
-- remain disabled by 028_disable_booking_actions.sql.
grant execute on function public.request_campus_visit(uuid,timestamptz,integer,text)
  to authenticated;

alter table public.campus_visit_bookings
  add column if not exists student_confirmed_at timestamptz;

create policy booking_student_profile_read
on public.profiles for select to authenticated
using (
  exists (
    select 1 from public.campus_visit_bookings booking
    where booking.student_id = profiles.id
      and public.can_manage(booking.institution_id,'bookings')
  )
);

create policy visit_booking_slot_read
on public.campus_visit_slots for select to authenticated
using (
  exists (
    select 1 from public.campus_visit_bookings booking
    where booking.slot_id=campus_visit_slots.id
      and booking.student_id=auth.uid()
  )
);

create policy visit_booking_institution_read
on public.institutions for select to authenticated
using (
  exists (
    select 1 from public.campus_visit_bookings booking
    where booking.institution_id=institutions.id
      and booking.student_id=auth.uid()
  )
);

create function public.decide_campus_visit(booking uuid, decision text)
returns void language plpgsql security definer set search_path=''
as $$
declare b public.campus_visit_bookings%rowtype; visit_end timestamptz;
begin
  if auth.uid() is null or decision not in ('confirmed','rejected') then
    raise exception 'Invalid campus visit decision.';
  end if;
  select * into b from public.campus_visit_bookings where id=booking for update;
  if b.id is null then raise exception 'Campus visit request not found.'; end if;
  if not public.can_manage(b.institution_id,'bookings') then raise exception 'Access denied.'; end if;
  if b.status not in ('pending','reschedule_requested') then
    raise exception 'This campus visit request has already been handled.';
  end if;
  select ends_at into visit_end from public.campus_visit_slots where id=b.slot_id;
  if visit_end is null or visit_end<=now() then raise exception 'This campus visit time has passed.'; end if;

  update public.campus_visit_bookings
  set status=decision::public.booking_status,updated_at=now()
  where id=booking;

  perform public.notify_user(
    b.student_id,
    case when decision='confirmed' then 'Campus visit confirmed' else 'Campus visit declined' end,
    case when decision='confirmed'
      then 'The university confirmed your campus visit. Please confirm your attendance from your student dashboard.'
      else 'The university could not confirm your campus visit. Check your dashboard for details.' end,
    'booking',booking
  );
  insert into public.audit_logs(actor_user_id,action,entity_type,entity_id)
  values(auth.uid(),'campus_visit_'||decision,'campus_visit_booking',booking);
end
$$;
revoke all on function public.decide_campus_visit(uuid,text) from public,anon;
grant execute on function public.decide_campus_visit(uuid,text) to authenticated;

create function public.student_confirm_campus_visit(booking uuid)
returns void language plpgsql security definer set search_path=''
as $$
declare b public.campus_visit_bookings%rowtype; visit_end timestamptz;
begin
  if auth.uid() is null then raise exception 'Please sign in first.'; end if;
  select * into b from public.campus_visit_bookings where id=booking for update;
  if b.id is null then raise exception 'Campus visit not found.'; end if;
  if b.student_id<>auth.uid() then raise exception 'Access denied.'; end if;
  if b.status<>'confirmed' then raise exception 'Wait for the university to confirm this visit first.'; end if;
  if b.student_confirmed_at is not null then raise exception 'You have already confirmed this visit.'; end if;
  select ends_at into visit_end from public.campus_visit_slots where id=b.slot_id;
  if visit_end is null or visit_end<=now() then raise exception 'This campus visit time has passed.'; end if;

  update public.campus_visit_bookings
  set student_confirmed_at=now(),updated_at=now()
  where id=booking;
  insert into public.audit_logs(actor_user_id,action,entity_type,entity_id)
  values(auth.uid(),'student_confirmed_campus_visit','campus_visit_booking',booking);
end
$$;
revoke all on function public.student_confirm_campus_visit(uuid) from public,anon;
grant execute on function public.student_confirm_campus_visit(uuid) to authenticated;

commit;
