-- ============================================================================
-- MPWatcher · Fase D: histórico de ofertas y análisis competitivo
-- Datos abiertos de ChileCompra (lic-da) agregados para el plan gratuito:
--   hist_tenders (1 fila por licitación) · hist_bids (1 fila por licitación × oferente)
-- Acceso solo mediante RPC: las personas naturales (RUT < 50.000.000) se anonimizan.
-- ============================================================================
create table if not exists public.hist_tenders (
  codigo             text primary key,
  nombre             text,
  organismo_codigo   text,
  organismo          text,
  region             text,
  tipo               text,
  estado             text,
  rubro              text,              -- familia UNSPSC (4 dígitos) predominante
  fecha_publicacion  date,
  fecha_adjudicacion date,
  numero_oferentes   integer,
  monto_estimado     numeric(16, 0),
  monto_adjudicado   numeric(16, 0),
  periodo            text,
  search_tsv         tsvector generated always as (to_tsvector('spanish', coalesce(nombre, ''))) stored
);
create index if not exists hist_tenders_rubro_idx on public.hist_tenders (rubro, fecha_adjudicacion);
create index if not exists hist_tenders_org_idx on public.hist_tenders (organismo_codigo);
create index if not exists hist_tenders_tsv_idx on public.hist_tenders using gin (search_tsv);

create table if not exists public.bidders (
  rut     text primary key,
  nombre  text
);

create table if not exists public.hist_bids (
  tender_codigo     text not null references public.hist_tenders (codigo) on delete cascade,
  rut               text not null,
  monto_ofertado    numeric(16, 0),
  monto_adjudicado  numeric(16, 0),
  gano              boolean not null default false,
  primary key (tender_codigo, rut)
);
create index if not exists hist_bids_rut_idx on public.hist_bids (rut);

alter table public.hist_tenders enable row level security;   -- solo vía RPC
alter table public.bidders enable row level security;
alter table public.hist_bids enable row level security;

-- Nombre visible de un oferente: las personas naturales se anonimizan
create or replace function public.bidder_label(p_rut text, p_nombre text)
returns text language sql immutable as $$
  select case when coalesce(nullif(split_part(p_rut, '-', 1), ''), '0')::bigint < 50000000
              then 'Persona natural (anonimizada)' else coalesce(p_nombre, p_rut) end;
$$;

-- Competencia agregada por rubro y región (se refresca al importar)
create materialized view if not exists public.mv_competition as
select t.rubro, t.region, b.rut,
       count(*) as ofertas, count(*) filter (where b.gano) as ganadas,
       sum(b.monto_adjudicado) as monto_ganado, max(t.fecha_adjudicacion) as ultima
from public.hist_bids b join public.hist_tenders t on t.codigo = b.tender_codigo
where t.rubro is not null
group by 1, 2, 3;
create unique index if not exists mv_competition_uidx on public.mv_competition (rubro, region, rut);
create index if not exists mv_competition_rubro_idx on public.mv_competition (rubro, ganadas desc);

create or replace function public.refresh_market_views()
returns void language plpgsql security definer set search_path = '' as $$
begin
  refresh materialized view concurrently public.mv_competition;
end $$;
revoke execute on function public.refresh_market_views() from public, anon, authenticated;

-- Rubros (familias UNSPSC) a partir de un código o un texto
create or replace function public.resolve_rubros(p_q text)
returns text[] language sql stable security definer set search_path = '' as $$
  select case
    when p_q ~ '^\s*\d{4}(\s*,\s*\d{4})*\s*$' then regexp_split_to_array(regexp_replace(p_q, '\s', '', 'g'), ',')
    else coalesce((select array_agg(distinct codigo) from public.rubro_catalog
                   where public.norm_txt(nombre) like '%' || public.norm_txt(p_q) || '%'
                      or public.norm_txt(array_to_string(productos || sugeridas, ' ')) like '%' || public.norm_txt(p_q) || '%'), '{}')
  end;
$$;

-- RUT de la organización del usuario (normalizado como en el histórico)
create or replace function public.my_org_rut()
returns text language sql stable security definer set search_path = '' as $$
  select o.rut from public.organizations o where o.id = public.my_org_id();
$$;

-- ---------------------------------------------------------------------------
-- HERRAMIENTAS (security definer: acceso controlado y anonimización)
-- ---------------------------------------------------------------------------
-- Mis ofertas: dónde participó la empresa, si ganó y contra quién
create or replace function public.tool_my_bids(p_meses integer default 6)
returns jsonb language sql stable security definer set search_path = '' as $$
  with me as (select public.my_org_rut() as rut),
  mine as (
    select b.*, t.nombre, t.organismo, t.region, t.fecha_adjudicacion, t.numero_oferentes, t.monto_adjudicado as monto_total
    from public.hist_bids b join public.hist_tenders t on t.codigo = b.tender_codigo
    where b.rut = (select rut from me)
      and coalesce(t.fecha_adjudicacion, t.fecha_publicacion) >= (current_date - make_interval(months => least(coalesce(p_meses, 6), 24)))::date
  )
  select case when (select rut from me) is null then
    jsonb_build_object('error', 'Tu empresa no tiene RUT registrado. Búscala en Perfiles → Nuevo perfil para vincularlo.')
  else jsonb_build_object(
    'rut', (select rut from me),
    'resumen', (select jsonb_build_object('ofertas', count(*), 'ganadas', count(*) filter (where gano),
                 'tasa_adjudicacion_pct', round(100.0 * count(*) filter (where gano) / nullif(count(*), 0), 1),
                 'monto_ganado', sum(monto_adjudicado)) from mine),
    'ultimas', coalesce((select jsonb_agg(x) from (
       select m.tender_codigo as codigo, m.nombre, m.organismo, m.region, m.fecha_adjudicacion, m.numero_oferentes,
              m.gano, m.monto_ofertado, m.monto_adjudicado,
              (select public.bidder_label(w.rut, d.nombre) from public.hist_bids w left join public.bidders d on d.rut = w.rut
               where w.tender_codigo = m.tender_codigo and w.gano and w.rut <> m.rut order by w.monto_adjudicado desc nulls last limit 1) as ganador
       from mine m order by m.fecha_adjudicacion desc nulls last limit 25) x), '[]'::jsonb),
    'cobertura', (select jsonb_build_object('desde', min(periodo), 'hasta', max(periodo)) from public.hist_tenders))
  end;
$$;

-- Análisis de una licitación histórica: todas las ofertas ordenadas (post mortem)
create or replace function public.tool_tender_bids(p_codigo text)
returns jsonb language sql stable security definer set search_path = '' as $$
  with t as (select * from public.hist_tenders where codigo = upper(trim(p_codigo))),
  me as (select public.my_org_rut() as rut)
  select case when not exists (select 1 from t) then
    jsonb_build_object('error', 'No hay datos históricos de ofertas para esa licitación (los datos abiertos se publican con un mes de desfase).')
  else jsonb_build_object(
    'licitacion', (select jsonb_build_object('codigo', codigo, 'nombre', nombre, 'organismo', organismo, 'region', region, 'tipo', tipo,
                    'estado', estado, 'fecha_adjudicacion', fecha_adjudicacion, 'oferentes', numero_oferentes,
                    'monto_estimado', monto_estimado, 'monto_adjudicado', monto_adjudicado) from t),
    'ofertas', (select jsonb_agg(jsonb_build_object(
                  'oferente', case when b.rut = (select rut from me) then 'TU EMPRESA' else public.bidder_label(b.rut, d.nombre) end,
                  'monto_ofertado', b.monto_ofertado, 'gano', b.gano, 'monto_adjudicado', b.monto_adjudicado,
                  'es_mi_empresa', b.rut = (select rut from me)) order by b.gano desc, b.monto_ofertado asc nulls last)
                from public.hist_bids b left join public.bidders d on d.rut = b.rut where b.tender_codigo = (select codigo from t)),
    'nota', 'Montos totales ofertados por oferente (suma de ítems). La adjudicación también depende de criterios técnicos, no solo del precio.')
  end;
$$;

-- Competidores en un rubro (y región opcional)
create or replace function public.tool_competitors(p_rubro text, p_region text default null, p_limit integer default 10)
returns jsonb language sql stable security definer set search_path = '' as $$
  with r as (select public.resolve_rubros(p_rubro) as codes),
  c as (
    select m.rut, sum(m.ofertas) ofertas, sum(m.ganadas) ganadas, sum(m.monto_ganado) monto_ganado, max(m.ultima) ultima
    from public.mv_competition m cross join r
    where m.rubro = any (r.codes)
      and (p_region is null or public.norm_txt(m.region) like '%' || public.norm_txt(p_region) || '%')
    group by m.rut
  )
  select jsonb_build_object(
    'rubros', (select codes from r),
    'competidores', coalesce((select jsonb_agg(x) from (
        select case when c.rut = public.my_org_rut() then 'TU EMPRESA' else public.bidder_label(c.rut, d.nombre) end as oferente,
               c.ofertas, c.ganadas, round(100.0 * c.ganadas / nullif(c.ofertas, 0), 1) as tasa_pct, c.monto_ganado, c.ultima
        from c left join public.bidders d on d.rut = c.rut
        order by c.ganadas desc, c.monto_ganado desc nulls last limit least(coalesce(p_limit, 10), 25)) x), '[]'::jsonb),
    'total_oferentes', (select count(*) from c),
    'cobertura', (select jsonb_build_object('desde', min(periodo), 'hasta', max(periodo)) from public.hist_tenders));
$$;

-- Compradores clave de un rubro
create or replace function public.tool_key_buyers(p_rubro text, p_region text default null, p_limit integer default 10)
returns jsonb language sql stable security definer set search_path = '' as $$
  with r as (select public.resolve_rubros(p_rubro) as codes),
  t as (select h.* from public.hist_tenders h cross join r where h.rubro = any (r.codes)
          and (p_region is null or public.norm_txt(h.region) like '%' || public.norm_txt(p_region) || '%'))
  select jsonb_build_object(
    'rubros', (select codes from r),
    'compradores', coalesce((select jsonb_agg(x) from (
        select organismo, region, count(*) as licitaciones, sum(monto_adjudicado) as monto_adjudicado,
               round(avg(numero_oferentes), 1) as oferentes_promedio,
               array_agg(distinct extract(month from coalesce(fecha_adjudicacion, fecha_publicacion))::int) as meses
        from t group by 1, 2 order by count(*) desc limit least(coalesce(p_limit, 10), 25)) x), '[]'::jsonb),
    'oferentes_promedio_rubro', (select round(avg(numero_oferentes), 1) from t));
$$;

-- Licitaciones similares ya adjudicadas (referencia de montos)
create or replace function public.tool_similar_awarded(p_q text, p_region text default null, p_limit integer default 10)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(x), '[]'::jsonb) from (
    select t.codigo, t.nombre, t.organismo, t.region, t.fecha_adjudicacion, t.numero_oferentes, t.monto_adjudicado,
           (select public.bidder_label(b.rut, d.nombre) from public.hist_bids b left join public.bidders d on d.rut = b.rut
            where b.tender_codigo = t.codigo and b.gano order by b.monto_adjudicado desc nulls last limit 1) as ganador
    from public.hist_tenders t
    where t.search_tsv @@ websearch_to_tsquery('spanish', p_q) and t.monto_adjudicado > 0
      and (p_region is null or public.norm_txt(t.region) like '%' || public.norm_txt(p_region) || '%')
    order by t.fecha_adjudicacion desc nulls last limit least(coalesce(p_limit, 10), 25)
  ) x;
$$;

-- Funcionalidad Pro: en el plan Gratis se limita el detalle
create or replace function public.market_access()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('full', public.has_feature(public.my_org_id(), 'market_intel'));
$$;

do $$
declare f text;
begin
  foreach f in array array['tool_my_bids(integer)', 'tool_tender_bids(text)', 'tool_competitors(text,text,integer)',
                           'tool_key_buyers(text,text,integer)', 'tool_similar_awarded(text,text,integer)',
                           'market_access()', 'my_org_rut()', 'resolve_rubros(text)'] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated, service_role', f);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- Radar semanal: competidores y compradores clave de los rubros de cada organización
-- ---------------------------------------------------------------------------
create or replace function public.enqueue_weekly_radar()
returns integer language sql security definer set search_path = '' as $$
  with orgs as (
    select w.org_id, array_agg(distinct c) as rubros
    from public.watch_profiles w, unnest(w.categorias) c
    where w.active group by 1
  ), sent as (
    select pgmq.send('agent_tasks', jsonb_build_object('kind', 'radar', 'org_id', org_id, 'rubros', rubros)) from orgs
  )
  select count(*)::int from sent;
$$;
revoke execute on function public.enqueue_weekly_radar() from public, anon, authenticated;
-- Lunes 08:30 en Chile
select cron.schedule('weekly-radar', '30 11 * * 1', $$ select public.enqueue_weekly_radar() $$);
