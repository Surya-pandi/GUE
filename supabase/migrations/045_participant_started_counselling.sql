begin;

-- Either booked participant can start at any hour, independently of the scheduled time.
-- Locking the appointment makes repeated or simultaneous starts idempotent.
create or replace function public.start_video_counselling(appointment uuid)
returns uuid language plpgsql security definer set search_path='' as $$
declare a public.counselling_appointments%rowtype; notice uuid; recipient uuid; student_started boolean;
begin
  select * into a from public.counselling_appointments where id=appointment for update;
  if not found or auth.uid() is null or (a.student_id<>auth.uid() and not public.can_host_video_counselling(appointment)) then
    raise exception 'Only the booked student, assigned counsellor or university host can start this session.';
  end if;
  if a.status<>'confirmed' or a.meeting_ended_at is not null then raise exception 'This appointment is no longer available to start.'; end if;
  select id into notice from public.notifications where related_entity_id=a.id and notification_type='counselling_started' limit 1;
  if a.live_ends_at is not null then return notice; end if;
  student_started := a.student_id=auth.uid();
  if student_started then
    select coalesce(c.user_id,i.owner_user_id) into recipient
    from public.institutions i left join public.counsellors c on c.id=a.counsellor_id
    where i.id=a.institution_id;
  else recipient:=a.student_id;
  end if;
  update public.counselling_appointments set meeting_started_at=now(),live_ends_at=now()+make_interval(mins=>a.duration_minutes),updated_at=now() where id=a.id;
  insert into public.notifications(user_id,title,message,notification_type,related_entity_id)
    values(recipient,case when student_started then 'Your student has started the session' else 'Your university has started the session' end,'Your private video counselling room is ready. Join now.','counselling_started',a.id) returning id into notice;
  insert into public.email_outbox(notification_id,recipient,subject,body)
    select notice,u.email,'Your video counselling session is ready','Your video counselling session has started. Open your private room to join now.'||E'\n\nhttps://guxpo.com/counselling/join/'||a.id::text
    from auth.users u join public.profiles p on p.id=u.id where u.id=recipient and p.email_notifications and u.email is not null;
  insert into public.counselling_push_outbox(notification_id,subscription_id)
    select notice,s.id from public.web_push_subscriptions s where s.user_id=recipient;
  return notice;
end $$;
revoke all on function public.start_video_counselling(uuid) from public,anon;
grant execute on function public.start_video_counselling(uuid) to authenticated;

notify pgrst, 'reload schema';
commit;
