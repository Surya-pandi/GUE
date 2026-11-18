begin;

-- A single host policy shared by the page, token, end and extension handlers.
create or replace function public.can_host_video_counselling(appointment uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select auth.uid() is not null and exists (
   select 1 from public.counselling_appointments a
   where a.id=appointment and (
     (a.counsellor_id is null and public.can_manage(a.institution_id,'bookings'))
     or exists (
       select 1 from public.counsellors c
       join public.institution_staff s on s.institution_id=c.institution_id and s.user_id=c.user_id
       where c.id=a.counsellor_id and c.user_id=auth.uid()
         and c.status='active' and s.status='active'
     )
   )
 )
$$;
revoke all on function public.can_host_video_counselling(uuid) from public,anon;
grant execute on function public.can_host_video_counselling(uuid) to authenticated;

create or replace function public.extend_video_counselling(appointment uuid)
returns smallint language plpgsql security definer set search_path='' as $$
declare current_row public.counselling_appointments%rowtype; next_duration smallint;
begin
  select * into current_row from public.counselling_appointments where id=appointment for update;
  if not found or current_row.status<>'confirmed' or current_row.meeting_started_at is null then raise exception 'Only an active counselling session can be extended.'; end if;
  if not public.can_host_video_counselling(appointment) then raise exception 'Only the active session host can extend this session.'; end if;
  if current_row.duration_minutes>=180 then raise exception 'This session has reached the maximum duration.'; end if;
  next_duration:=current_row.duration_minutes+15;
  update public.counselling_appointments set duration_minutes=next_duration,ends_at=starts_at+make_interval(mins=>next_duration),updated_at=now() where id=current_row.id;
  return next_duration;
end $$;

create or replace function public.claim_counselling_reminders()
returns table(delivery_id uuid,appointment_id uuid,recipient_user_id uuid,reminder_kind text,recipient_email text,student_name text,university_name text,counsellor_name text,starts_at timestamptz,room_name text,timezone text)
language plpgsql security definer set search_path='' as $$
begin
  with due_appointments as (
    select a.id,a.student_id,coalesce(c.user_id,(select i.owner_user_id from public.institutions i where i.id=a.institution_id)) as counsellor_user
    from public.counselling_appointments a left join public.counsellors c on c.id=a.counsellor_id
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
  left join public.counsellors c on c.id=a.counsellor_id
  cross join lateral (values(a.student_id),(coalesce(c.user_id,(select i.owner_user_id from public.institutions i where i.id=a.institution_id)))) participants(user_id)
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
      and exists(
        select 1 from public.counselling_appointments a
        join public.institutions i on i.id=a.institution_id
        left join public.counsellors c on c.id=a.counsellor_id
        join public.profiles recipient on recipient.id=d.recipient_user_id
        where a.id=d.appointment_id and a.status='confirmed' and recipient.email_notifications
          and d.recipient_user_id in (a.student_id,coalesce(c.user_id,i.owner_user_id))
      )
    order by d.available_at,d.id for update skip locked limit 100
  ), claimed as (
      update public.counselling_reminder_deliveries d
      set status='processing',attempts=d.attempts+1,locked_until=now()+interval '5 minutes'
      from picked where d.id=picked.id returning d.id,d.appointment_id,d.recipient_user_id,d.reminder_kind
  )
  select cl.id,cl.appointment_id,cl.recipient_user_id,cl.reminder_kind,u.email,p.full_name,i.name,coalesce(c.full_name,'University team'),a.starts_at,a.room_name,i.counselling_timezone
  from claimed cl
  join public.counselling_appointments a on a.id=cl.appointment_id
  left join public.counsellors c on c.id=a.counsellor_id
  join public.institutions i on i.id=a.institution_id
  join auth.users u on u.id=cl.recipient_user_id
  join public.profiles p on p.id=a.student_id;
end $$;
commit;
