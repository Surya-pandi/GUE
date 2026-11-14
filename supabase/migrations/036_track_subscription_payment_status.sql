begin;

alter table public.institutions
  add column subscription_paid_at timestamptz;

-- Preserve real payments if this migration is applied after payments exist.
update public.institutions i
set subscription_paid_at = paid.last_captured_at
from (
  select institution_id, max(captured_at) as last_captured_at
  from public.institution_payments
  where status = 'captured'
  group by institution_id
) paid
where i.id = paid.institution_id;

create function public.mark_institution_plan_paid()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'captured' and old.status is distinct from new.status then
    update public.institutions
    set subscription_paid_at = coalesce(new.captured_at, now())
    where id = new.institution_id;
  end if;
  return new;
end
$$;

revoke all on function public.mark_institution_plan_paid() from public, anon, authenticated;

create trigger institution_plan_payment_captured
after update of status on public.institution_payments
for each row
execute function public.mark_institution_plan_paid();

commit;
