begin;

create table public.institution_counselling_weekly_hours (
  institution_id uuid not null references public.institutions on delete cascade,
  weekday smallint not null check (weekday between 0 and 6),
  starts_at time not null,
  ends_at time not null,
  timezone text not null default 'Asia/Kolkata',
  primary key (institution_id, weekday),
  check (ends_at > starts_at)
);

alter table public.institution_counselling_weekly_hours enable row level security;
revoke all on public.institution_counselling_weekly_hours from public, anon, authenticated;
grant select on public.institution_counselling_weekly_hours to authenticated;
create policy institution_counselling_weekly_hours_read
  on public.institution_counselling_weekly_hours for select to authenticated
  using (public.can_manage(institution_id, 'bookings'));

-- Preserve a shared existing schedule as the university's default. Days whose
-- active counsellors do not all share the same hours are left unseeded.
with active_counsellors as (
  select c.institution_id, c.id
  from public.counsellors c
  join public.institution_staff s
    on s.institution_id = c.institution_id
   and s.user_id = c.user_id
   and s.status = 'active'
  where c.status = 'active'
), active_counts as (
  select institution_id, count(*) as counsellor_count
  from active_counsellors
  group by institution_id
), shared_hours as (
  select c.institution_id,
         h.weekday,
         min(h.starts_at) as starts_at,
         min(h.ends_at) as ends_at,
         min(h.timezone) as timezone,
         count(distinct c.id) as counsellor_count
  from active_counsellors c
  join public.counsellor_working_hours h on h.counsellor_id = c.id
  group by c.institution_id, h.weekday
  having min(h.starts_at) = max(h.starts_at)
     and min(h.ends_at) = max(h.ends_at)
     and min(h.timezone) = max(h.timezone)
)
insert into public.institution_counselling_weekly_hours
  (institution_id, weekday, starts_at, ends_at, timezone)
select h.institution_id, h.weekday, h.starts_at, h.ends_at, h.timezone
from shared_hours h
join active_counts c using (institution_id)
where h.counsellor_count = c.counsellor_count;

commit;
