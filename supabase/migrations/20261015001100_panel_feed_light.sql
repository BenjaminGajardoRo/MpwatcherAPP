-- Feed del panel más liviano: solo la frase de resumen de la IA
-- Feed del panel: una fila por licitación, opcionalmente filtrado por perfil
create or replace function public.panel_feed(
  p_profile uuid default null,
  p_statuses text[] default array['new', 'seen'],
  p_order text default 'score',      -- score | cierre | recientes
  p_limit integer default 60
)
returns table (
  codigo text, score real, score_detail jsonb, status text, is_new boolean,
  profiles jsonb, matched_at timestamptz, tender jsonb
)
language sql stable security definer set search_path = '' as $$
  with o as (select public.my_org_id() as id),
  m as (
    select mt.*, w.name as profile_name
    from public.matches mt
    join public.watch_profiles w on w.id = mt.profile_id
    where mt.org_id = (select id from o)
      and (p_profile is null or mt.profile_id = p_profile)
  ),
  g as (
    select m.tender_codigo,
           max(m.score) as score,
           (array_agg(m.score_detail order by m.score desc))[1] as score_detail,
           -- estado más "avanzado" entre las coincidencias de la licitación
           (array_agg(m.status::text order by array_position(
              array['submitted', 'preparing', 'saved', 'dismissed', 'seen', 'new'], m.status::text)))[1] as status,
           bool_or(m.status = 'new') as is_new,
           jsonb_agg(distinct jsonb_build_object('id', m.profile_id, 'name', m.profile_name)) as profiles,
           max(m.created_at) as matched_at
    from m group by m.tender_codigo
  )
  select g.tender_codigo, g.score, g.score_detail, g.status, g.is_new, g.profiles, g.matched_at,
         jsonb_build_object(
           'codigo', t.codigo, 'nombre', t.nombre, 'organismo_nombre', t.organismo_nombre, 'region', t.region,
           'tipo', t.tipo, 'monto_estimado', t.monto_estimado, 'moneda', t.moneda, 'fecha_cierre', t.fecha_cierre,
           'tender_ai', (select jsonb_build_object('summary', jsonb_build_object('resumen', a.summary->>'resumen'), 'rubro', a.rubro, 'apta_pyme', a.apta_pyme)
                         from public.tender_ai a where a.tender_codigo = t.codigo))
  from g join public.tenders t on t.codigo = g.tender_codigo
  where t.fecha_cierre > now() and g.status = any (p_statuses)
  order by
    case when p_order = 'cierre' then extract(epoch from t.fecha_cierre) end asc,
    case when p_order = 'recientes' then extract(epoch from g.matched_at) end desc,
    g.score desc
  limit p_limit;
$$;

