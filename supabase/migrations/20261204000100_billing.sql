-- Pagos con Mercado Pago. Todo lo escribe el servidor (service_role); los usuarios solo leen lo suyo.
create table if not exists public.billing_checkouts (
  id              uuid primary key default gen_random_uuid(),   -- viaja como external_reference
  org_id          uuid not null references public.organizations (id) on delete cascade,
  kind            text not null check (kind in ('subscription', 'upgrade')),
  plan_code       text not null references public.plans (code),
  amount          integer not null check (amount > 0),          -- CLP, sin decimales
  provider_sub_id text unique,                                  -- id de la suscripción (o de la preferencia)
  target_sub_id   text,                                         -- upgrade: suscripción que se sube de plan
  init_point      text,
  status          text not null default 'pending',
  created_by      uuid references auth.users (id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create index if not exists billing_checkouts_org_idx on public.billing_checkouts (org_id, created_at desc);

create table if not exists public.payments (
  id                  bigint generated always as identity primary key,
  org_id              uuid references public.organizations (id) on delete set null,
  checkout_id         uuid references public.billing_checkouts (id) on delete set null,
  provider            text not null default 'mercadopago',
  provider_payment_id text not null,
  plan_code           text not null,
  amount              numeric not null,
  status              text not null,
  applied             boolean not null default false,   -- true: este pago ya dio su mes (no se repite)
  note                text,
  paid_at             timestamptz,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  unique (provider, provider_payment_id)
);
create index if not exists payments_org_idx on public.payments (org_id, created_at desc);
create index if not exists payments_checkout_idx on public.payments (checkout_id);

alter table public.billing_checkouts enable row level security;
alter table public.payments enable row level security;
drop policy if exists payments_member_select on public.payments;
create policy payments_member_select on public.payments for select to authenticated using (public.is_org_member(org_id));
revoke all on public.billing_checkouts, public.payments from anon, authenticated;
grant select on public.payments to authenticated;
grant all on public.billing_checkouts, public.payments to service_role;
revoke insert, update, delete, truncate on public.subscriptions, public.plans from anon, authenticated;

-- Un plan pagado vale hasta el fin del período + 3 días de gracia; al cancelar, justo hasta el fin del período.
create or replace function public.org_plan_code(p_org uuid)
returns text language sql stable security definer set search_path = '' as $$
  select coalesce((
    select s.plan_code from public.subscriptions s
    where s.org_id = p_org
      and ((s.status in ('active', 'past_due') and (s.current_period_end is null and s.status = 'active'
              or s.current_period_end + interval '3 days' >= now()))
           or (s.status = 'trialing' and coalesce(s.trial_ends_at, now()) >= now())
           or (s.status = 'canceled' and s.current_period_end >= now()))
  ), 'free');
$$;

-- Registra un pago y, si está aprobado, da el mes UNA sola vez aunque el aviso llegue repetido.
create or replace function public.billing_apply_payment(
  p_checkout uuid, p_payment_id text, p_status text, p_amount numeric, p_currency text, p_paid_at timestamptz)
returns text language plpgsql security definer set search_path = '' as $$
declare
  c public.billing_checkouts;
  s public.subscriptions;
  p public.payments;
  v_note text;
begin
  select * into c from public.billing_checkouts where id = p_checkout;
  if not found then return 'sin_compra'; end if;
  select * into s from public.subscriptions where org_id = c.org_id for update;  -- un pago a la vez por empresa
  if not found then return 'sin_suscripcion'; end if;
  select * into c from public.billing_checkouts where id = p_checkout;

  insert into public.payments (org_id, checkout_id, provider_payment_id, plan_code, amount, status, paid_at)
  values (c.org_id, c.id, p_payment_id, c.plan_code, p_amount, p_status, p_paid_at)
  on conflict (provider, provider_payment_id) do update
    set status = case when public.payments.status in ('refunded', 'charged_back') then public.payments.status else excluded.status end,
        paid_at = coalesce(excluded.paid_at, public.payments.paid_at), updated_at = now()
  returning * into p;
  if p.checkout_id is distinct from c.id then return 'pago_de_otra_compra'; end if;

  if p.status = 'approved' and not p.applied then
    if p_currency is distinct from 'CLP' or p_amount <> c.amount then
      v_note := 'monto_no_coincide';
    elsif c.kind = 'upgrade' and (s.provider_sub_id is distinct from c.target_sub_id or s.status <> 'active') then
      v_note := 'suscripcion_cambio';
    elsif c.kind = 'subscription' and s.provider_sub_id is not null and s.provider_sub_id <> c.provider_sub_id
          and s.status = 'active' and s.current_period_end > now() then
      v_note := 'suscripcion_duplicada';
    end if;
    if v_note is not null then
      update public.payments set note = v_note where id = p.id;   -- queda para revisión y devolución
      return v_note;
    end if;
    if c.kind = 'upgrade' then
      update public.subscriptions set plan_code = c.plan_code, updated_at = now() where org_id = c.org_id;
      update public.billing_checkouts set plan_code = c.plan_code,
             amount = (select price_clp from public.plans where code = c.plan_code), updated_at = now()
       where provider_sub_id = c.target_sub_id;
      update public.billing_checkouts set status = 'done', updated_at = now() where id = c.id;
    else
      update public.subscriptions set
        plan_code = c.plan_code, provider = 'mercadopago', provider_sub_id = c.provider_sub_id,
        status = case when c.status = 'cancelled' then 'canceled' else 'active' end::public.subscription_status,
        current_period_end = greatest(coalesce(p_paid_at, now()),
          case when s.plan_code <> 'free' and s.current_period_end is not null then s.current_period_end end) + interval '1 month',
        updated_at = now()
      where org_id = c.org_id;
    end if;
    update public.payments set applied = true, note = null where id = p.id;
    return 'aplicado';
  end if;

  -- Devolución o contracargo del pago vigente: el plan termina ahora
  if p.status in ('refunded', 'charged_back') and p.applied then
    update public.payments set applied = false, note = 'devuelto' where id = p.id;
    if c.kind = 'upgrade' or s.provider_sub_id = c.provider_sub_id then
      if not exists (select 1 from public.payments x where x.org_id = c.org_id and x.applied and x.paid_at > p.paid_at) then
        update public.subscriptions set status = 'canceled', current_period_end = now() - interval '1 second', updated_at = now() where org_id = c.org_id;
        return 'devuelto_cancelar';
      end if;
    end if;
    return 'devuelto';
  end if;
  return 'registrado';
end $$;

-- Estado de la suscripción según Mercado Pago
create or replace function public.billing_set_status(p_checkout uuid, p_status text)
returns void language plpgsql security definer set search_path = '' as $$
declare c public.billing_checkouts;
begin
  update public.billing_checkouts set status = p_status, updated_at = now() where id = p_checkout returning * into c;
  if not found or c.kind <> 'subscription' then return; end if;
  if p_status in ('cancelled', 'paused') then
    update public.subscriptions set status = 'canceled', updated_at = now()
     where org_id = c.org_id and provider_sub_id = c.provider_sub_id and status in ('active', 'past_due');
  elsif p_status = 'authorized' then
    update public.subscriptions set status = 'active', provider_sub_id = c.provider_sub_id, updated_at = now()
     where org_id = c.org_id and status = 'canceled' and plan_code = c.plan_code and current_period_end > now()
       and provider = 'mercadopago' and not exists (select 1 from public.payments x where x.org_id = c.org_id and x.note = 'devuelto'
             and x.updated_at > c.created_at);
  end if;
end $$;

-- Plan vigente de la empresa del usuario (para mostrar en la web)
create or replace function public.my_plan()
returns text language sql stable security definer set search_path = '' as $$ select public.org_plan_code(public.my_org_id()) $$;

revoke execute on function public.billing_apply_payment(uuid, text, text, numeric, text, timestamptz),
  public.billing_set_status(uuid, text), public.my_plan() from public, anon, authenticated;
grant execute on function public.billing_apply_payment(uuid, text, text, numeric, text, timestamptz),
  public.billing_set_status(uuid, text) to service_role;
grant execute on function public.my_plan() to authenticated;
