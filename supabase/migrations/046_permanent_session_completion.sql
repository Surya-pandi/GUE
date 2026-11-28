begin;

-- Completion is permanent, including for service-role updates and delayed webhooks.
create function public.preserve_counselling_completion()
returns trigger language plpgsql set search_path='' as $$
begin
  if old.status='completed' or old.meeting_ended_at is not null then
    if new.status is distinct from old.status
      or new.meeting_ended_at is distinct from old.meeting_ended_at
      or new.meeting_started_at is distinct from old.meeting_started_at
      or new.live_ends_at is distinct from old.live_ends_at
      or new.room_name is distinct from old.room_name then
      raise exception 'This session has ended permanently. The student must request a new video session.';
    end if;
  end if;
  if new.meeting_ended_at is not null and new.status='confirmed' then
    new.status:='completed';
  end if;
  if new.status='completed' and new.meeting_ended_at is null then
    new.meeting_ended_at:=now();
  end if;
  return new;
end $$;

-- Normalize older rows that recorded an end without a completed status.
update public.counselling_appointments set status='completed'
where meeting_ended_at is not null and status='confirmed';

create trigger preserve_counselling_completion before update on public.counselling_appointments
for each row execute function public.preserve_counselling_completion();

notify pgrst, 'reload schema';
commit;
