-- ============================================================================
-- MPWatcher · Fase A: capa de herramientas del agente, chat y registro de ejecuciones
-- Las herramientas son RPC `security invoker`: se ejecutan con la sesión del usuario
-- y RLS garantiza que solo vea datos de su organización.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- Planes: acceso y cuotas de IA (Gemini en tier gratuito → cuotas conservadoras)
-- ---------------------------------------------------------------------------
update public.plans set
  features = features || '{"chat_ai": true, "agents": false, "market_intel": false}'::jsonb,
  limits   = limits   || '{"chat_messages": 20, "agent_runs": 30}'::jsonb
where code = 'free';
update public.plans set
  features = features || '{"chat_ai": true, "agents": true, "market_intel": true}'::jsonb,
  limits   = limits   || '{"chat_messages": 500, "agent_runs": 300}'::jsonb
where code = 'pro';
update public.plans set
  features = features || '{"chat_ai": true, "agents": true, "market_intel": true}'::jsonb,
  limits   = limits   || '{"chat_messages": 2000, "agent_runs": 1500}'::jsonb
where code = 'team';

-- Consume una unidad de cuota mensual de la organización del usuario (atómico)
create or replace function public.consume_quota(p_metric text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_org uuid := public.my_org_id();
  v_limit int;
  v_period text := to_char(now() at time zone 'America/Santiago', 'YYYY-MM');
  v_used int;
begin
  if v_org is null then return jsonb_build_object('allowed', false, 'reason', 'sin_organizacion'); end if;
  v_limit := public.org_limit(v_org, p_metric);
  insert into public.usage_counters (org_id, metric, period, value) values (v_org, p_metric, v_period, 0)
  on conflict (org_id, metric, period) do nothing;
  update public.usage_counters set value = value + 1
   where org_id = v_org and metric = p_metric and period = v_period and (v_limit < 0 or value < v_limit)
  returning value into v_used;
  if v_used is null then
    select value into v_used from public.usage_counters where org_id = v_org and metric = p_metric and period = v_period;
    return jsonb_build_object('allowed', false, 'used', v_used, 'limit', v_limit);
  end if;
  return jsonb_build_object('allowed', true, 'used', v_used, 'limit', v_limit);
end $$;

create or replace function public.quota_status(p_metric text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'used', coalesce((select value from public.usage_counters
                      where org_id = public.my_org_id() and metric = p_metric
                        and period = to_char(now() at time zone 'America/Santiago', 'YYYY-MM')), 0),
    'limit', public.org_limit(public.my_org_id(), p_metric));
$$;

-- ---------------------------------------------------------------------------
-- Chat
-- ---------------------------------------------------------------------------
create table if not exists public.chat_threads (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references public.organizations (id) on delete cascade,
  user_id     uuid not null references auth.users (id) on delete cascade,
  title       text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists chat_threads_user_idx on public.chat_threads (user_id, updated_at desc);

create table if not exists public.chat_messages (
  id          text primary key,                 -- id del mensaje generado por el SDK
  thread_id   uuid not null references public.chat_threads (id) on delete cascade,
  role        text not null check (role in ('user', 'assistant', 'system')),
  parts       jsonb not null,
  feedback    smallint check (feedback in (-1, 1)),
  created_at  timestamptz not null default now()
);
create index if not exists chat_messages_thread_idx on public.chat_messages (thread_id, created_at);

alter table public.chat_threads enable row level security;
alter table public.chat_messages enable row level security;
create policy chat_threads_own on public.chat_threads for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()) and public.is_org_member(org_id));
create policy chat_messages_own on public.chat_messages for all to authenticated
  using (exists (select 1 from public.chat_threads t where t.id = thread_id and t.user_id = (select auth.uid())))
  with check (exists (select 1 from public.chat_threads t where t.id = thread_id and t.user_id = (select auth.uid())));

create trigger chat_threads_touch before update on public.chat_threads
  for each row execute function public.touch_updated_at();

-- ---------------------------------------------------------------------------
-- Registro de ejecuciones de IA (chat y agentes automáticos)
-- ---------------------------------------------------------------------------
create table if not exists public.agent_runs (
  id           bigint generated always as identity primary key,
  org_id       uuid references public.organizations (id) on delete cascade,
  user_id      uuid references auth.users (id) on delete set null,
  kind         text not null,                -- chat | watcher | bases | post_mortem | radar | daily
  trigger      text,
  status       text not null default 'running' check (status in ('running', 'ok', 'error', 'skipped')),
  model        text,
  steps        jsonb not null default '[]'::jsonb,   -- herramientas usadas por paso
  tokens_in    integer not null default 0,
  tokens_out   integer not null default 0,
  error        text,
  started_at   timestamptz not null default now(),
  finished_at  timestamptz
);
create index if not exists agent_runs_org_idx on public.agent_runs (org_id, started_at desc);
create index if not exists agent_runs_kind_idx on public.agent_runs (kind, started_at desc);
alter table public.agent_runs enable row level security;
create policy agent_runs_member_select on public.agent_runs for select to authenticated
  using (public.is_org_member(org_id));

create or replace view public.agent_usage_daily with (security_invoker = true) as
select (started_at at time zone 'America/Santiago')::date as dia, kind, count(*) as ejecuciones,
       count(*) filter (where status = 'error') as errores,
       sum(tokens_in) as tokens_in, sum(tokens_out) as tokens_out,
       round(avg(extract(epoch from finished_at - started_at))::numeric, 1) as segundos_promedio
from public.agent_runs group by 1, 2;
revoke all on public.agent_usage_daily from anon, authenticated;

-- ---------------------------------------------------------------------------
-- HERRAMIENTAS (todas security invoker → RLS)
-- ---------------------------------------------------------------------------
create or replace function public.norm_txt(p text)
returns text language sql immutable as $$ select lower(extensions.unaccent('extensions.unaccent', coalesce(p, ''))) $$;

-- Buscar licitaciones por texto y filtros
create or replace function public.tool_search_tenders(
  p_q text default null, p_region text default null, p_tipo text default null,
  p_monto_min numeric default null, p_monto_max numeric default null,
  p_solo_abiertas boolean default true, p_cierra_en_dias integer default null,
  p_organismo text default null, p_limit integer default 10)
returns jsonb language sql stable security invoker set search_path = '' as $$
  with r as (
    select t.codigo, t.nombre, t.organismo_nombre, t.region, t.comuna, t.tipo, t.monto_estimado, t.moneda,
           t.fecha_publicacion, t.fecha_cierre, t.estado_nombre,
           a.summary ->> 'resumen' as resumen, a.rubro, a.apta_pyme,
           case when coalesce(p_q, '') = '' then 0
                else pg_catalog.ts_rank(t.search_tsv, websearch_to_tsquery('spanish', p_q)) end as rank
    from public.tenders t
    left join public.tender_ai a on a.tender_codigo = t.codigo
    where t.detail_fetched_at is not null
      and (not coalesce(p_solo_abiertas, true) or (t.estado = 5 and t.fecha_cierre > now()))
      and (coalesce(p_q, '') = ''
           or t.search_tsv @@ websearch_to_tsquery('spanish', p_q)
           or to_tsvector('spanish', coalesce(array_to_string(a.keywords, ' '), '') || ' ' || coalesce(a.rubro, ''))
              @@ websearch_to_tsquery('spanish', p_q))
      and (p_region is null or public.norm_txt(t.region) like '%' || public.norm_txt(p_region) || '%')
      and (p_tipo is null or t.tipo = upper(p_tipo))
      and (p_monto_min is null or t.monto_estimado >= p_monto_min)
      and (p_monto_max is null or t.monto_estimado <= p_monto_max)
      and (p_cierra_en_dias is null or t.fecha_cierre <= now() + make_interval(days => p_cierra_en_dias))
      and (p_organismo is null or public.norm_txt(t.organismo_nombre) like '%' || public.norm_txt(p_organismo) || '%')
    order by rank desc, t.fecha_cierre asc nulls last
    limit least(coalesce(p_limit, 10), 25)
  )
  select jsonb_build_object(
    'total_mostrados', (select count(*) from r),
    'licitaciones', coalesce((select jsonb_agg(to_jsonb(r) - 'rank') from r), '[]'::jsonb));
$$;

-- Ficha completa de una licitación + relación con la organización del usuario
create or replace function public.tool_tender_detail(p_codigo text)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select case when t.codigo is null then jsonb_build_object('error', 'Licitación no encontrada: ' || p_codigo)
  else jsonb_build_object(
    'codigo', t.codigo, 'nombre', t.nombre, 'descripcion', left(t.descripcion, 1500),
    'estado', t.estado_nombre, 'tipo', t.tipo, 'organismo', t.organismo_nombre, 'unidad', t.unidad_nombre,
    'region', t.region, 'comuna', t.comuna, 'monto_estimado', t.monto_estimado, 'moneda', t.moneda,
    'fecha_publicacion', t.fecha_publicacion, 'fecha_cierre', t.fecha_cierre, 'fecha_adjudicacion', t.fecha_adjudicacion,
    'fin_preguntas', t.raw -> 'Fechas' ->> 'FechaFinal',
    'analisis_ia', (select a.summary from public.tender_ai a where a.tender_codigo = t.codigo),
    'items', (select jsonb_agg(jsonb_build_object('producto', i.nombre_producto, 'detalle', left(i.descripcion, 200),
                                                 'cantidad', i.cantidad, 'unidad', i.unidad, 'categoria', i.categoria)
                               order by i.correlativo)
              from (select * from public.tender_items where tender_codigo = t.codigo order by correlativo limit 30) i),
    'mi_relacion', (select jsonb_build_object('puntaje', max(m.score),
                       'estado', (array_agg(m.status::text order by m.score desc))[1],
                       'perfiles', jsonb_agg(distinct w.name))
                    from public.matches m join public.watch_profiles w on w.id = m.profile_id
                    where m.tender_codigo = t.codigo),
    'url_oficial', 'https://www.mercadopublico.cl/Procurement/Modules/RFB/DetailsAcquisition.aspx?idlicitacion=' || t.codigo)
  end
  from (select 1) d left join public.tenders t on t.codigo = upper(trim(p_codigo));
$$;

-- Estadísticas de mercado sobre las licitaciones registradas
create or replace function public.tool_market_stats(p_q text default null, p_region text default null, p_dias integer default 90)
returns jsonb language sql stable security invoker set search_path = '' as $$
  with base as (
    select t.*, a.rubro from public.tenders t
    left join public.tender_ai a on a.tender_codigo = t.codigo
    where t.detail_fetched_at is not null
      and t.fecha_publicacion >= now() - make_interval(days => least(coalesce(p_dias, 90), 730))
      and (coalesce(p_q, '') = '' or t.search_tsv @@ websearch_to_tsquery('spanish', p_q)
           or to_tsvector('spanish', coalesce(array_to_string(a.keywords, ' '), '') || ' ' || coalesce(a.rubro, ''))
              @@ websearch_to_tsquery('spanish', p_q))
      and (p_region is null or public.norm_txt(t.region) like '%' || public.norm_txt(p_region) || '%')
  )
  select jsonb_build_object(
    'licitaciones', (select count(*) from base),
    'abiertas_hoy', (select count(*) from base where estado = 5 and fecha_cierre > now()),
    'monto_estimado_total', (select sum(monto_estimado) from base),
    'con_monto_publicado', (select count(*) from base where monto_estimado is not null),
    'por_tipo', (select jsonb_object_agg(tipo, n) from (select coalesce(tipo, '?') tipo, count(*) n from base group by 1) x),
    'top_organismos', (select jsonb_agg(x) from (select organismo_nombre as organismo, count(*) as licitaciones
                        from base group by 1 order by 2 desc limit 8) x),
    'top_regiones', (select jsonb_agg(x) from (select region, count(*) as licitaciones
                     from base group by 1 order by 2 desc limit 6) x),
    'top_rubros', (select jsonb_agg(x) from (select rubro, count(*) as licitaciones
                   from base where rubro is not null group by 1 order by 2 desc limit 8) x),
    'cobertura_desde', (select min(fecha_publicacion)::date from public.tenders where detail_fetched_at is not null),
    'nota', 'Datos de las licitaciones registradas por MPWatcher; el histórico completo de ofertas y adjudicaciones aún se está incorporando.'
  );
$$;

-- Licitaciones en seguimiento de la organización
create or replace function public.tool_followed_tenders()
returns jsonb language sql stable security invoker set search_path = '' as $$
  select coalesce(jsonb_agg(x order by x.fecha_cierre), '[]'::jsonb) from (
    select distinct on (t.codigo) t.codigo, t.nombre, t.organismo_nombre, t.estado_nombre, t.fecha_cierre, m.status::text as estado_seguimiento
    from public.matches m join public.tenders t on t.codigo = m.tender_codigo
    where m.status in ('saved', 'preparing', 'submitted')
    order by t.codigo
  ) x;
$$;

revoke execute on function public.consume_quota(text) from public, anon;
revoke execute on function public.quota_status(text) from public, anon;
grant execute on function public.consume_quota(text), public.quota_status(text) to authenticated;
do $$
declare f text;
begin
  foreach f in array array[
    'tool_search_tenders(text,text,text,numeric,numeric,boolean,integer,text,integer)',
    'tool_tender_detail(text)', 'tool_market_stats(text,text,integer)', 'tool_followed_tenders()'
  ] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated, service_role', f);
  end loop;
end $$;

-- Retención: conversaciones 12 meses, ejecuciones 6 meses
create or replace function public.purge_old_records()
returns void language plpgsql security definer set search_path = '' as $$
begin
  delete from public.analytics_events where created_at < now() - interval '13 months';
  delete from public.ingest_runs where started_at < now() - interval '30 days';
  delete from public.supplier_lookups where fetched_at < now() - interval '90 days';
  delete from public.chat_threads where updated_at < now() - interval '12 months';
  delete from public.agent_runs where started_at < now() - interval '6 months';
  delete from cron.job_run_details where end_time < now() - interval '7 days';
end $$;
