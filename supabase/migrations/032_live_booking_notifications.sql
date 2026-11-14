  begin;

  -- Enable private live updates for each user's own notifications.
  do $$
  begin
    if not exists (
      select 1 from pg_publication_tables
      where pubname='supabase_realtime'
        and schemaname='public'
        and tablename='notifications'
    ) then
      alter publication supabase_realtime add table public.notifications;
    end if;
  end
  $$;

  -- Existing booking triggers already queue email on insert and update. Add an
  -- in-app notification for university-side changes and student visit RSVPs.
  create or replace function public.email_booking_event()
  returns trigger language plpgsql security definer set search_path=''
  as $$
  declare
    student_email text;
    owner_email text;
    official_email text;
    owner_id uuid;
    university_name text;
    event_title text;
    event_body text;
    event_time text;
    event_kind text;
    changed boolean;
    acknowledgement_changed boolean := false;
    manager boolean := false;
    appointment_start timestamptz;
  begin
    select u.email into student_email from auth.users u where u.id=new.student_id;
    select i.name,i.official_email,u.id,u.email
      into university_name,official_email,owner_id,owner_email
    from public.institutions i join auth.users u on u.id=i.owner_user_id
    where i.id=new.institution_id;

    if tg_table_name='counselling_bookings' then
      event_kind:='online counselling';
      appointment_start:=new.starts_at;
    else
      event_kind:='campus visit';
      select starts_at into appointment_start
        from public.campus_visit_slots where id=new.slot_id;
      if tg_op='UPDATE' then
        acknowledgement_changed:=new.student_confirmed_at is distinct from old.student_confirmed_at;
      end if;
    end if;
    event_time:=to_char(appointment_start at time zone 'Asia/Kolkata','DD Mon YYYY, HH12:MI AM')||' IST';
    changed:=tg_op='INSERT'
      or new.status is distinct from old.status
      or new.slot_id is distinct from old.slot_id
      or acknowledgement_changed;
    if not changed then return new; end if;

    if tg_op='INSERT' then
      event_title:='Booking request received: '||event_kind;
      event_body:='A student requested '||event_kind||' with '||university_name||' for '||event_time||'. The request is pending university confirmation. View the request in your GUXPO dashboard.';
    elsif acknowledgement_changed then
      event_title:='Campus visit attendance confirmed';
      event_body:='The student confirmed attendance for the campus visit with '||university_name||' at '||event_time||'.';
    else
      event_title:='Booking update: '||event_kind||' ('||replace(new.status::text,'_',' ')||')';
      event_body:='The '||event_kind||' booking with '||university_name||' is now '||replace(new.status::text,'_',' ')||'. Scheduled time: '||event_time||'. View the latest details in your GUXPO dashboard.';
    end if;

    perform public.queue_transactional_email(
      array[student_email,owner_email,official_email],event_title,event_body
    );

    if tg_op='UPDATE' then
      manager:=public.can_manage(new.institution_id,'bookings');
      if acknowledgement_changed then
        perform public.notify_user(new.student_id,event_title,event_body,'booking',new.id);
        perform public.notify_user(owner_id,event_title,event_body,'booking',new.id);
      elsif manager then
        perform public.notify_user(owner_id,event_title,event_body,'booking',new.id);
      end if;
    end if;
    return new;
  end
  $$;

  commit;
