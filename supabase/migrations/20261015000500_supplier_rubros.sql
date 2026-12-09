-- ============================================================================
-- MPWatcher · Datos del proveedor por RUT, catálogo de rubros y vocabulario
-- ============================================================================

-- Datos de la empresa obtenidos desde Mercado Público
alter table public.organizations
  add column if not exists actividad text,
  add column if not exists comuna text,
  add column if not exists supplier_data jsonb,
  add column if not exists supplier_fetched_at timestamptz;

-- Rubros (familias UNSPSC de 4 dígitos) elegidos en cada perfil
alter table public.watch_profiles
  add column if not exists categorias text[] not null default '{}';

-- Caché de consultas por RUT (evita gastar el ticket de la API en cada búsqueda)
create table if not exists public.supplier_lookups (
  rut          text primary key,          -- normalizado: 12345678-9
  found        boolean not null,
  data         jsonb not null default '{}'::jsonb,
  fetched_at   timestamptz not null default now()
);
alter table public.supplier_lookups enable row level security;  -- solo service role

-- ---------------------------------------------------------------------------
-- Catálogo de rubros: familias UNSPSC presentes en licitaciones recientes,
-- con sus productos oficiales y palabras clave frecuentes como sugerencias.
-- ---------------------------------------------------------------------------
create materialized view if not exists public.rubro_catalog as
with fam as (
  select left(i.categoria_codigo, 4) as codigo,
         split_part(min(i.categoria), ' / ', 1) as segmento,
         split_part(min(i.categoria), ' / ', 2) as nombre,
         count(distinct i.tender_codigo) as licitaciones
  from public.tender_items i
  join public.tenders t on t.codigo = i.tender_codigo
  where i.categoria_codigo ~ '^\d{4}' and t.fecha_publicacion > now() - interval '120 days'
  group by 1
),
productos as (
  select left(i.categoria_codigo, 4) as codigo, lower(trim(i.nombre_producto)) as termino, count(*) as n
  from public.tender_items i
  where i.nombre_producto is not null and length(trim(i.nombre_producto)) between 3 and 60
  group by 1, 2
),
ia as (
  select left(i.categoria_codigo, 4) as codigo, lower(k) as termino, count(distinct a.tender_codigo) as n
  from public.tender_ai a
  join public.tender_items i on i.tender_codigo = a.tender_codigo
  cross join lateral unnest(a.keywords) k
  -- fuera nombres de compradores y lugares, que no describen lo que se vende
  where lower(k) !~ '(hospital|municipalidad|servicio de salud|carabineros|ejército|armada|universidad|región|regional|gobierno|ministerio|dirección|cesfam|liceo|escuela|santiago|valparaíso|biobío|araucanía|maule|ñuble|coquimbo|antofagasta|tarapacá|atacama|magallanes|aysén|los lagos|los ríos|arica|higgins|metropolitana|vialidad)'
    and length(k) between 3 and 40
  group by 1, 2
)
select f.codigo, f.segmento, f.nombre, f.licitaciones,
       coalesce((select array_agg(p.termino order by p.n desc)
                 from (select * from productos p where p.codigo = f.codigo order by n desc limit 6) p), '{}') as productos,
       coalesce((select array_agg(x.termino order by x.n desc)
                 from (select * from ia x where x.codigo = f.codigo order by n desc limit 10) x), '{}') as sugeridas
from fam f;

create unique index if not exists rubro_catalog_codigo_idx on public.rubro_catalog (codigo);
grant select on public.rubro_catalog to authenticated;

-- Vocabulario de términos reales (para validar palabras clave y sugerir correcciones)
create materialized view if not exists public.keyword_vocab as
select termino, sum(n)::int as n from (
  select lower(k) as termino, 1 as n from public.tender_ai a, unnest(a.keywords) k
  union all
  select lower(trim(i.nombre_producto)), 1 from public.tender_items i where i.nombre_producto is not null
) s
where length(termino) between 3 and 60
group by 1;

create unique index if not exists keyword_vocab_termino_idx on public.keyword_vocab (termino);
create index if not exists keyword_vocab_trgm_idx on public.keyword_vocab using gin (termino extensions.gin_trgm_ops);
revoke all on public.keyword_vocab from anon, authenticated;

-- Valida palabras clave: cuántas licitaciones abiertas las contienen y, si no hay
-- ninguna, la alternativa más parecida del vocabulario (errores de tipeo).
create or replace function public.check_keywords(p_keywords text[])
returns table (keyword text, open_count integer, suggestion text)
language plpgsql stable security definer set search_path = '' as $$
declare
  k text;
begin
  foreach k in array p_keywords loop
    keyword := k;
    select count(*)::int into open_count
    from public.tenders t
    left join public.tender_ai a on a.tender_codigo = t.codigo
    where t.estado = 5 and t.fecha_cierre > now()
      and (t.search_tsv @@ plainto_tsquery('spanish', k)
           or to_tsvector('spanish', coalesce(array_to_string(a.keywords, ' '), '')) @@ plainto_tsquery('spanish', k));
    suggestion := null;
    if open_count = 0 then
      select v.termino into suggestion from public.keyword_vocab v
      where extensions.similarity(v.termino, lower(k)) > 0.35 and v.termino <> lower(k)
      order by extensions.similarity(v.termino, lower(k)) desc, v.n desc limit 1;
    end if;
    return next;
  end loop;
end $$;
revoke execute on function public.check_keywords(text[]) from public, anon;
grant execute on function public.check_keywords(text[]) to authenticated;

-- Refresco horario de los catálogos
create or replace function public.refresh_catalogs()
returns void language plpgsql security definer set search_path = '' as $$
begin
  refresh materialized view concurrently public.rubro_catalog;
  refresh materialized view concurrently public.keyword_vocab;
end $$;
revoke execute on function public.refresh_catalogs() from public, anon, authenticated;
select cron.schedule('refresh-catalogs', '7 * * * *', $$ select public.refresh_catalogs() $$);

-- ---------------------------------------------------------------------------
-- Matching: los rubros elegidos suman +0.15 al puntaje
-- ---------------------------------------------------------------------------

create or replace function public.compute_match(p_profile public.watch_profiles, p_codigo text)
returns table (score real, detail jsonb)
language plpgsql stable security definer set search_path = '' as $$
declare
  t public.tenders;
  v_doc tsvector;
  v_kw_total int := coalesce(array_length(p_profile.keywords, 1), 0);
  v_kw_hits text[] := '{}';
  v_kw_score real := 0;
  v_sim real;
  v_sem real;
  v_score real;
  v_kw text;
  v_emb extensions.vector;
  v_cat_hit boolean := false;
begin
  select * into t from public.tenders where codigo = p_codigo;
  if not found or t.estado is distinct from 5 or t.fecha_cierre <= now() then return; end if;

  -- Filtros duros
  if cardinality(p_profile.regions) > 0 and not (public.norm_region(t.region) = any (select public.norm_region(r) from unnest(p_profile.regions) r)) then return; end if;
  if cardinality(p_profile.tipos) > 0 and not (t.tipo = any (p_profile.tipos)) then return; end if;
  if p_profile.monto_min is not null and t.monto_estimado is not null and t.monto_estimado < p_profile.monto_min then return; end if;
  if p_profile.monto_max is not null and t.monto_estimado is not null and t.monto_estimado > p_profile.monto_max then return; end if;
  if cardinality(p_profile.unspsc) > 0 and not exists (
       select 1 from public.tender_items i, unnest(p_profile.unspsc) u
       where i.tender_codigo = p_codigo and i.unspsc like u || '%') then return; end if;

  -- Documento de texto: título + descripción + ítems + keywords de la IA
  select t.search_tsv
         || to_tsvector('spanish', coalesce(string_agg(coalesce(i.nombre_producto, '') || ' ' || coalesce(i.descripcion, ''), ' '), ''))
         || to_tsvector('spanish', coalesce((select array_to_string(a.keywords, ' ') || ' ' || coalesce(a.rubro, '')
                                             from public.tender_ai a where a.tender_codigo = p_codigo), ''))
    into v_doc
  from public.tender_items i where i.tender_codigo = p_codigo;

  if cardinality(p_profile.excluded_keywords) > 0 then
    foreach v_kw in array p_profile.excluded_keywords loop
      if v_doc @@ plainto_tsquery('spanish', v_kw) then return; end if;
    end loop;
  end if;

  if v_kw_total > 0 then
    foreach v_kw in array p_profile.keywords loop
      if v_doc @@ plainto_tsquery('spanish', v_kw) then v_kw_hits := v_kw_hits || v_kw; end if;
    end loop;
    -- con 1 acierto ya se considera relevante; más aciertos suben el puntaje
    v_kw_score := least(1.0, (cardinality(v_kw_hits)::real / least(v_kw_total, 3)));
  end if;

  select a.embedding into v_emb from public.tender_ai a where a.tender_codigo = p_codigo;
  if p_profile.embedding is not null and v_emb is not null then
    v_sim := 1 - (p_profile.embedding operator(extensions.<=>) v_emb);
    v_sem := greatest(0, least(1, (v_sim - 0.55) / 0.25));
  end if;

  -- Rubros elegidos por el usuario (familias UNSPSC de 4 dígitos): suman puntaje, no excluyen
  if cardinality(p_profile.categorias) > 0 then
    select exists (select 1 from public.tender_items i
                   where i.tender_codigo = p_codigo and left(i.categoria_codigo, 4) = any (p_profile.categorias))
      into v_cat_hit;
  end if;

  if v_sem is null then
    v_score := v_kw_score;
  elsif v_kw_total = 0 then
    v_score := v_sem;
  else
    v_score := 0.45 * v_kw_score + 0.55 * v_sem;
  end if;

  if v_cat_hit then v_score := least(1.0, v_score + 0.15); end if;

  return query select v_score, jsonb_build_object(
    'keyword_hits', to_jsonb(v_kw_hits), 'keyword_score', round(v_kw_score::numeric, 3),
    'similarity', round(v_sim::numeric, 3), 'semantic_score', round(v_sem::numeric, 3), 'category_hit', v_cat_hit);
end $$;

revoke execute on function public.compute_match(public.watch_profiles, text) from public, anon, authenticated;
