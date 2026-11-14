begin;

alter table public.institutions
  add column subscription_expires_at timestamptz;

-- Give already published institutions a 100-day transition period before the plan is required.
update public.institutions
set subscription_expires_at = now() + interval '100 days'
where verification_status = 'approved'
  and published_at is not null;

create table public.institution_payments (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions on delete cascade,
  owner_user_id uuid not null references public.profiles on delete restrict,
  razorpay_order_id text not null unique,
  razorpay_payment_id text unique,
  amount_paise integer not null check (amount_paise = 5900000),
  status text not null default 'created' check (status in ('created', 'captured')),
  created_at timestamptz not null default now(),
  captured_at timestamptz
);
alter table public.institution_payments enable row level security;
revoke all on public.institution_payments from public, anon, authenticated;
grant select, insert, update on public.institution_payments to service_role;

create or replace function public.can_manage(i uuid, permission text default 'profile')
returns boolean language sql stable security definer set search_path=''
as $$
  select public.is_admin() or exists (
    select 1 from public.institutions inst
    where inst.id = i
      and inst.subscription_expires_at > now()
      and (
        inst.owner_user_id = auth.uid()
        or exists (
          select 1 from public.institution_staff staff
          where staff.institution_id = inst.id
            and staff.user_id = auth.uid()
            and staff.status = 'active'
            and permission = any(staff.permissions)
        )
      )
  )
$$;

create or replace function public.is_public(i uuid)
returns boolean language sql stable security definer set search_path=''
as $$
  select exists (
    select 1 from public.institutions
    where id = i
      and verification_status = 'approved'
      and published_at is not null
      and subscription_expires_at > now()
  )
$$;

create policy institution_subscription_read on public.institutions
  for select to authenticated
  using (
    owner_user_id = auth.uid()
    or exists (
      select 1 from public.institution_staff staff
      where staff.institution_id = institutions.id
        and staff.user_id = auth.uid()
        and staff.status = 'active'
    )
  );

create function public.activate_institution_payment(order_id text, payment_id text)
returns void language plpgsql security definer set search_path=''
as $$
declare
  payment public.institution_payments%rowtype;
begin
  select * into payment
  from public.institution_payments p
  where p.razorpay_order_id = order_id
  for update;

  if payment.id is null then
    raise exception 'Payment order not found.';
  end if;
  if payment.status = 'captured' then
    if payment.razorpay_payment_id <> payment_id then
      raise exception 'Payment order was already completed.';
    end if;
    return;
  end if;
  if payment.status <> 'created' then
    raise exception 'Payment order is not pending.';
  end if;

  update public.institutions
  set subscription_expires_at = greatest(coalesce(subscription_expires_at, now()), now()) + interval '100 days'
  where id = payment.institution_id;
  update public.institution_payments
  set razorpay_payment_id = payment_id,
      status = 'captured',
      captured_at = now()
  where id = payment.id;
end
$$;
revoke all on function public.activate_institution_payment(text, text) from public, anon, authenticated;
grant execute on function public.activate_institution_payment(text, text) to service_role;

commit;
