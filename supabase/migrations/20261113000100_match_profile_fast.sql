-- ============================================================================
-- match_profile más rápido: con ~5.000 licitaciones abiertas, evaluarlas una por una
-- e insertar cada coincidencia por separado superaba el tiempo máximo de una consulta (8 s).
-- Ahora:
--   1. se preseleccionan candidatos con índices (texto, ítems, rubros y vecinos semánticos HNSW),
--   2. un pre-ranking barato deja los 400 más prometedores y solo a ellos se les calcula el puntaje,
--   3. se insertan en bloque las 300 mejores (las siguientes llegan como coincidencias nuevas).
-- ============================================================================
create or replace function public.match_profile(p_profile_id uuid)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  wp public.watch_profiles;
  v_q tsquery;
  v_kw text;
  n int := 0;
begin
  select * into wp from public.watch_profiles where id = p_profile_id;
  if not found then return 0; end if;
  if auth.role() <> 'service_role' and not public.is_org_member(wp.org_id) then
    raise exception 'forbidden';
  end if;

  -- El índice HNSW devuelve como máximo ef_search resultados: se amplía para los 300 vecinos
  perform set_config('hnsw.ef_search', '300', true);

  -- Consulta OR con todas las palabras clave (cada una como en compute_match)
  foreach v_kw in array wp.keywords loop
    v_q := case when v_q is null then plainto_tsquery('spanish', v_kw) else v_q || plainto_tsquery('spanish', v_kw) end;
  end loop;

  with abiertas as (
    select t.codigo, t.search_tsv from public.tenders t
    where t.estado = 5 and t.fecha_cierre > now() and t.detail_fetched_at is not null
      and (cardinality(wp.regions) = 0 or public.norm_region(t.region) = any (select public.norm_region(r) from unnest(wp.regions) r))
      and (cardinality(wp.tipos) = 0 or t.tipo = any (wp.tipos))
      and (wp.monto_min is null or t.monto_estimado is null or t.monto_estimado >= wp.monto_min)
      and (wp.monto_max is null or t.monto_estimado is null or t.monto_estimado <= wp.monto_max)
  ),
  pre as (
    -- 1) texto en título/descripción (relevancia) o en palabras clave de la IA
    select a.codigo,
           pg_catalog.ts_rank(a.search_tsv, v_q)
           + case when to_tsvector('spanish', coalesce(array_to_string(ai.keywords, ' '), '') || ' ' || coalesce(ai.rubro, '')) @@ v_q
                  then 0.3 else 0 end as pre
    from abiertas a
    left join public.tender_ai ai on ai.tender_codigo = a.codigo
    where v_q is not null and (a.search_tsv @@ v_q
       or to_tsvector('spanish', coalesce(array_to_string(ai.keywords, ' '), '') || ' ' || coalesce(ai.rubro, '')) @@ v_q)
    union all
    -- 2) texto en los ítems
    select a.codigo, 0.2 from abiertas a
    where v_q is not null and exists (
      select 1 from public.tender_items i where i.tender_codigo = a.codigo
        and to_tsvector('spanish', coalesce(i.nombre_producto, '') || ' ' || coalesce(i.descripcion, '')) @@ v_q)
    union all
    -- 3) rubros elegidos
    select a.codigo, 0.4 from abiertas a
    where cardinality(wp.categorias) > 0 and exists (
      select 1 from public.tender_items i where i.tender_codigo = a.codigo and left(i.categoria_codigo, 4) = any (wp.categorias))
    union all
    -- 4) vecinos semánticos: primero el índice HNSW (sin filtros, para que lo use),
    --    luego se dejan solo las abiertas que pasan los filtros duros
    select x.codigo, 1 - x.dist from (
      select ai.tender_codigo as codigo, ai.embedding operator(extensions.<=>) wp.embedding as dist
      from public.tender_ai ai
      where wp.embedding is not null
      order by ai.embedding operator(extensions.<=>) wp.embedding
      limit 300
    ) x
    where x.codigo in (select codigo from abiertas)
  ),
  -- Pre-ranking barato: el puntaje detallado (más costoso) solo se calcula para los 400 mejores
  candidatos as (
    select codigo from pre group by codigo order by sum(pre) desc limit 400
  ),
  puntajes as (
    select c.codigo, r.score, r.detail
    from candidatos c cross join lateral public.compute_match(wp, c.codigo) r
    where r.score >= wp.min_score
  ),
  insertados as (
    insert into public.matches (profile_id, org_id, tender_codigo, score, score_detail)
    select wp.id, wp.org_id, p.codigo, p.score, p.detail from puntajes p
    order by p.score desc limit 300
    on conflict (profile_id, tender_codigo) do nothing
    returning 1
  )
  select count(*) into n from insertados;

  if n > 0 then
    insert into public.usage_counters (org_id, metric, period, value)
    values (wp.org_id, 'matches', to_char(now() at time zone 'America/Santiago', 'YYYY-MM'), n)
    on conflict (org_id, metric, period) do update set value = public.usage_counters.value + excluded.value;
  end if;
  return n;
end $$;
revoke execute on function public.match_profile(uuid) from public, anon;
grant execute on function public.match_profile(uuid) to authenticated;
