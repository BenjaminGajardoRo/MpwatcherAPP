-- Planes nuevos: sin plan Gratis. Al registrarse hay 7 días de prueba del plan Base.
-- Base (código 'pro') $24.990 · Pro (código 'team') $45.990 con competidores clave y rastreo de competencia.
-- Los códigos internos se mantienen para no romper pagos ni suscripciones ya creadas.

update public.plans set name = 'Base', price_clp = 24990,
  features = features || '{"competitor_tracking": false}'::jsonb where code = 'pro';
update public.plans set name = 'Pro', price_clp = 45990,
  features = features || '{"competitor_tracking": true}'::jsonb,
  limits = limits || '{"tracked_competitors": 30}'::jsonb where code = 'team';
-- 'free' queda solo como estado "sin plan vigente" (prueba vencida o plan terminado): no da acceso
update public.plans set name = 'Sin plan', price_clp = 0,
  features = (select jsonb_object_agg(k, false) from jsonb_object_keys(features) k) || '{"competitor_tracking": false}'::jsonb,
  limits = limits || '{"saved": 0, "keywords": 0, "profiles": 0, "agent_runs": 0, "chat_messages": 0, "bases_analysis": 0}'::jsonb
where code = 'free';
update public.plans set limits = limits || '{"tracked_competitors": 0}'::jsonb where code in ('free', 'pro');

-- Cuenta nueva: 7 días de prueba del plan Base
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_org uuid;
begin
  insert into public.profiles (id, full_name)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name'));

  insert into public.organizations (razon_social, created_by)
  values (new.raw_user_meta_data ->> 'company_name', new.id)
  returning id into v_org;

  insert into public.memberships (org_id, user_id, role) values (v_org, new.id, 'owner');
  insert into public.subscriptions (org_id, plan_code, status, trial_ends_at) values (v_org, 'pro', 'trialing', now() + interval '7 days');
  insert into public.notification_prefs (user_id) values (new.id);

  if new.raw_user_meta_data ? 'terms_version' then
    insert into public.legal_acceptances (user_id, document, version)
    values (new.id, 'terminos', new.raw_user_meta_data ->> 'terms_version'),
           (new.id, 'privacidad', new.raw_user_meta_data ->> 'privacy_version')
    on conflict do nothing;
  end if;
  return new;
end $$;

-- Las cuentas que estaban en Gratis reciben la misma prueba de 7 días desde hoy
update public.subscriptions set plan_code = 'pro', status = 'trialing', trial_ends_at = now() + interval '7 days', updated_at = now()
where plan_code = 'free' and provider_sub_id is null;

-- Al pagar durante la prueba no se pierden los días que quedaban: el mes parte cuando termina la prueba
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
          case when s.status <> 'trialing' and s.plan_code <> 'free' and s.current_period_end is not null then s.current_period_end end,
          case when s.status = 'trialing' then s.trial_ends_at end) + interval '1 month',
        trial_ends_at = null,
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

-- ───────────── Competencia (plan Pro) ─────────────

-- Solo empresas: los RUT bajo 50.000.000 son personas naturales y no se rastrean
create or replace function public.is_company_rut(p_rut text) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(p_rut ~ '^[0-9]{7,9}-[0-9K]$' and split_part(p_rut, '-', 1)::bigint >= 50000000, false)
$$;

create table public.tracked_competitors (
  org_id     uuid not null references public.organizations(id) on delete cascade,
  rut        text not null check (public.is_company_rut(rut)),
  nombre     text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (org_id, rut)
);
alter table public.tracked_competitors enable row level security;
create policy tracked_competitors_select on public.tracked_competitors for select to authenticated using (public.is_org_member(org_id));
create policy tracked_competitors_delete on public.tracked_competitors for delete to authenticated using (public.is_org_member(org_id));
create policy tracked_competitors_insert on public.tracked_competitors for insert to authenticated
  with check (public.is_org_member(org_id) and public.has_feature(org_id, 'competitor_tracking'));
grant select, insert, delete on public.tracked_competitors to authenticated;

create or replace function public.tracked_competitors_limit() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if (select count(*) from public.tracked_competitors where org_id = new.org_id) >= public.org_limit(new.org_id, 'tracked_competitors') then
    raise exception 'PLAN_LIMIT' using hint = 'Alcanzaste el máximo de competidores rastreados de tu plan.';
  end if;
  return new;
end $$;
create trigger tracked_competitors_limit before insert on public.tracked_competitors for each row execute function public.tracked_competitors_limit();

-- Adjudicaciones en vivo: se marca cuándo se conocieron para avisar solo las nuevas
alter table public.tender_awards add column if not exists seen_at timestamptz not null default now();
create index if not exists tender_awards_rut_norm_idx on public.tender_awards (replace(rut_proveedor, '.', ''));
create index if not exists tender_awards_seen_idx on public.tender_awards (seen_at);

-- Rubros (4 dígitos) de los perfiles activos de la empresa
create or replace function public.org_rubros(p_org uuid) returns text[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(distinct r), '{}') from (
    select unnest(p.categorias) r from public.watch_profiles p where p.org_id = p_org and p.active
    union
    select unnest(public.resolve_rubros(array_to_string(p.keywords, ' '))) from public.watch_profiles p
     where p.org_id = p_org and p.active and coalesce(array_length(p.categorias, 1), 0) = 0
  ) x where r ~ '^[0-9]{4}$'
$$;

-- Competidores clave: quienes más ganan en los rubros de la empresa y quienes compiten contra ella
create or replace function public.key_competitors(p_limit int default 15) returns jsonb
language sql stable security definer set search_path = '' as $$
  with o as (select public.my_org_id() id, public.my_org_rut() rut),
  ok as (select public.has_feature((select id from o), 'competitor_tracking') v),
  rub as (select public.org_rubros((select id from o)) codes),
  reg as (select array_agg(distinct public.norm_txt(r)) rs from public.watch_profiles p, unnest(p.regions) r
          where p.org_id = (select id from o) and p.active),
  en_rubro as (
    select m.rut, sum(m.ofertas) ofertas, sum(m.ganadas) ganadas, sum(m.monto_ganado) monto_ganado, max(m.ultima) ultima
    from public.mv_competition m, rub, reg
    where m.rubro = any (rub.codes) and public.is_company_rut(m.rut) and m.rut is distinct from (select rut from o)
      and (reg.rs is null or exists (select 1 from unnest(reg.rs) r where public.norm_txt(m.region) like '%' || r || '%'))
    group by m.rut),
  cara as (
    select b.rut, count(*) cruces, count(*) filter (where b.gano) me_gano
    from public.hist_bids mine join public.hist_bids b on b.tender_codigo = mine.tender_codigo and b.rut <> mine.rut
    where mine.rut = (select rut from o) and public.is_company_rut(b.rut)
    group by b.rut),
  todo as (
    select coalesce(e.rut, c.rut) rut, coalesce(e.ofertas, 0) ofertas, coalesce(e.ganadas, 0) ganadas, e.monto_ganado, e.ultima,
           coalesce(c.cruces, 0) cruces, coalesce(c.me_gano, 0) me_gano
    from en_rubro e full join cara c on c.rut = e.rut)
  select case when not (select v from ok) then jsonb_build_object('error', 'Disponible en el plan Pro.')
  else jsonb_build_object(
    'rubros', (select codes from rub),
    'competidores', coalesce((select jsonb_agg(x) from (
      select t.rut, coalesce(d.nombre, t.rut) nombre, t.ofertas, t.ganadas,
             round(100.0 * t.ganadas / nullif(t.ofertas, 0), 1) tasa_pct, t.monto_ganado, t.ultima,
             t.cruces as compitio_contigo, t.me_gano as te_gano,
             exists (select 1 from public.tracked_competitors k where k.org_id = (select id from o) and k.rut = t.rut) as rastreado
      from todo t left join public.bidders d on d.rut = t.rut
      order by t.me_gano * 3 + t.cruces + t.ganadas * 2 desc, t.monto_ganado desc nulls last
      limit least(greatest(coalesce(p_limit, 15), 1), 30)) x), '[]'::jsonb),
    'cobertura', (select jsonb_build_object('desde', min(periodo), 'hasta', max(periodo)) from public.hist_tenders))
  end
$$;

-- Ficha de un competidor: resultados, rubros, compradores, últimas adjudicaciones y cara a cara
create or replace function public.competitor_detail(p_rut text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_org uuid := public.my_org_id();
  v_me text := public.my_org_rut();
  v_rut text := upper(replace(trim(coalesce(p_rut, '')), '.', ''));
begin
  if not public.has_feature(v_org, 'competitor_tracking') then return jsonb_build_object('error', 'Disponible en el plan Pro.'); end if;
  if not public.is_company_rut(v_rut) then return jsonb_build_object('error', 'RUT de empresa no válido (las personas naturales no se muestran).'); end if;
  return (
    with b as (select x.*, t.nombre, t.organismo, t.region, t.rubro, t.fecha_adjudicacion, t.numero_oferentes
               from public.hist_bids x join public.hist_tenders t on t.codigo = x.tender_codigo where x.rut = v_rut),
    vivo as (select a.tender_codigo, t.nombre, t.organismo_nombre, t.region, sum(a.monto_total) monto, max(a.seen_at) visto
             from public.tender_awards a join public.tenders t on t.codigo = a.tender_codigo
             where replace(a.rut_proveedor, '.', '') = v_rut group by 1, 2, 3, 4)
    select jsonb_build_object(
      'rut', v_rut,
      'nombre', coalesce((select nombre from public.bidders where rut = v_rut), (select nombre from public.suppliers where replace(rut, '.', '') = v_rut limit 1), v_rut),
      'rastreado', exists (select 1 from public.tracked_competitors k where k.org_id = v_org and k.rut = v_rut),
      'resumen', (select jsonb_build_object('ofertas', count(*), 'ganadas', count(*) filter (where gano),
                   'tasa_pct', round(100.0 * count(*) filter (where gano) / nullif(count(*), 0), 1),
                   'monto_ganado', sum(monto_adjudicado) filter (where gano)) from b),
      'rubros', coalesce((select jsonb_agg(r) from (select b.rubro codigo, coalesce(c.nombre, b.rubro) nombre, count(*) ofertas, count(*) filter (where gano) ganadas
                 from b left join public.rubro_catalog c on c.codigo = b.rubro group by 1, 2 order by 4 desc, 3 desc limit 6) r), '[]'),
      'compradores', coalesce((select jsonb_agg(r) from (select organismo, count(*) filter (where gano) ganadas, sum(monto_adjudicado) filter (where gano) monto
                 from b group by 1 having count(*) filter (where gano) > 0 order by 2 desc, 3 desc nulls last limit 6) r), '[]'),
      'ultimas', coalesce((select jsonb_agg(r) from (select tender_codigo codigo, nombre, organismo, fecha_adjudicacion, gano, monto_ofertado, monto_adjudicado, numero_oferentes
                 from b order by fecha_adjudicacion desc nulls last limit 12) r), '[]'),
      'adjudicaciones_recientes', coalesce((select jsonb_agg(r) from (select tender_codigo codigo, nombre, organismo_nombre organismo, region, monto, visto
                 from vivo order by visto desc limit 10) r), '[]'),
      'cara_a_cara', case when v_me is null then null else (
         select jsonb_build_object('licitaciones', count(*), 'ganaste', count(*) filter (where m.gano), 'gano_el', count(*) filter (where x.gano))
         from public.hist_bids m join public.hist_bids x on x.tender_codigo = m.tender_codigo and x.rut = v_rut where m.rut = v_me) end,
      'cobertura', (select jsonb_build_object('desde', min(periodo), 'hasta', max(periodo)) from public.hist_tenders))
  );
end $$;

-- Competidores rastreados con su actividad de los últimos 30 días
create or replace function public.my_tracked_competitors() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(x order by x.adjudicaciones_30d desc, x.nombre), '[]'::jsonb) from (
    select k.rut, coalesce(d.nombre, k.nombre, k.rut) nombre, k.created_at,
      (select count(distinct a.tender_codigo) from public.tender_awards a where replace(a.rut_proveedor, '.', '') = k.rut and a.seen_at > now() - interval '30 days') adjudicaciones_30d,
      (select sum(a.monto_total) from public.tender_awards a where replace(a.rut_proveedor, '.', '') = k.rut and a.seen_at > now() - interval '30 days') monto_30d,
      (select count(*) filter (where b.gano) from public.hist_bids b where b.rut = k.rut) ganadas_historico
    from public.tracked_competitors k left join public.bidders d on d.rut = k.rut
    where k.org_id = public.my_org_id() and public.has_feature(k.org_id, 'competitor_tracking')) x
$$;

-- Busca empresas por nombre o RUT para rastrearlas
create or replace function public.search_competitors(p_q text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when not public.has_feature(public.my_org_id(), 'competitor_tracking') or length(trim(coalesce(p_q, ''))) < 3 then '[]'::jsonb
  else coalesce((select jsonb_agg(x) from (
    select d.rut, d.nombre, (select count(*) filter (where b.gano) from public.hist_bids b where b.rut = d.rut) ganadas
    from public.bidders d
    where public.is_company_rut(d.rut)
      and (public.norm_txt(d.nombre) like '%' || public.norm_txt(trim(p_q)) || '%' or d.rut = upper(replace(trim(p_q), '.', '')))
    order by 3 desc limit 10) x), '[]'::jsonb) end
$$;

-- Aviso cuando un competidor rastreado gana una licitación nueva
create or replace function public.notify_competitor_awards() returns int
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  insert into public.insights (org_id, kind, title, body, severity, tender_codigo, refs)
  select k.org_id, 'competencia',
         left(coalesce(d.nombre, k.nombre, k.rut) || ' ganó una licitación', 200),
         left(t.nombre || ' · ' || coalesce(t.organismo_nombre, '') ||
              coalesce(' · $' || to_char(sum(a.monto_total), 'FM999G999G999G999'), ''), 500),
         'info', a.tender_codigo, jsonb_build_object('rut', k.rut)
  from public.tracked_competitors k
  join public.tender_awards a on replace(a.rut_proveedor, '.', '') = k.rut and a.seen_at > k.created_at and a.seen_at > now() - interval '2 days'
  join public.tenders t on t.codigo = a.tender_codigo
  left join public.bidders d on d.rut = k.rut
  where public.has_feature(k.org_id, 'competitor_tracking')
    and not exists (select 1 from public.insights i where i.org_id = k.org_id and i.kind = 'competencia'
                    and i.tender_codigo = a.tender_codigo and i.refs ->> 'rut' = k.rut)
  group by k.org_id, k.rut, k.nombre, d.nombre, a.tender_codigo, t.nombre, t.organismo_nombre;
  get diagnostics n = row_count;
  return n;
end $$;

revoke execute on function public.notify_competitor_awards(), public.org_rubros(uuid) from public, anon, authenticated;
revoke execute on function public.key_competitors(int), public.competitor_detail(text), public.my_tracked_competitors(), public.search_competitors(text) from public, anon;
grant execute on function public.key_competitors(int), public.competitor_detail(text), public.my_tracked_competitors(), public.search_competitors(text) to authenticated;

select cron.schedule('competitor-alerts', '20 * * * *', 'select public.notify_competitor_awards()');
