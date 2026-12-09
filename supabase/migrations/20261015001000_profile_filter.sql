-- ============================================================================
-- MPWatcher · Panel filtrable por perfil
-- - Una licitación que calza con varios perfiles se muestra una sola vez
--   (con todos los perfiles que la encontraron).
-- - El estado (guardada, descartada…) es por licitación dentro de la organización.
-- ============================================================================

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
           'tender_ai', (select jsonb_build_object('summary', a.summary, 'rubro', a.rubro, 'apta_pyme', a.apta_pyme)
                         from public.tender_ai a where a.tender_codigo = t.codigo))
  from g join public.tenders t on t.codigo = g.tender_codigo
  where t.fecha_cierre > now() and g.status = any (p_statuses)
  order by
    case when p_order = 'cierre' then extract(epoch from t.fecha_cierre) end asc,
    case when p_order = 'recientes' then extract(epoch from g.matched_at) end desc,
    g.score desc
  limit p_limit;
$$;

-- Indicadores del panel (licitaciones distintas), opcionalmente por perfil
drop function if exists public.panel_stats();
create or replace function public.panel_stats(p_profile uuid default null)
returns jsonb language sql stable security definer set search_path = '' as $$
  with o as (select public.my_org_id() as id),
  m as (
    select mt.tender_codigo, mt.status, mt.created_at, t.fecha_cierre
    from public.matches mt
    join public.tenders t on t.codigo = mt.tender_codigo
    where mt.org_id = (select id from o) and t.fecha_cierre > now()
      and (p_profile is null or mt.profile_id = p_profile)
  ),
  per_tender as (
    select tender_codigo, min(fecha_cierre) as fecha_cierre, max(created_at) as created_at,
           bool_or(status in ('saved', 'preparing', 'submitted')) as tracked,
           bool_or(status = 'dismissed') and not bool_or(status in ('saved', 'preparing', 'submitted')) as dismissed
    from m group by tender_codigo
  )
  select jsonb_build_object(
    'profiles',    (select count(*) from public.watch_profiles w where w.org_id = (select id from o)),
    'open',        (select count(*) from per_tender where not tracked and not dismissed),
    'new_today',   (select count(*) from per_tender
                      where created_at >= date_trunc('day', now() at time zone 'America/Santiago') at time zone 'America/Santiago'),
    -- el cupo de seguimiento es de la organización, no del perfil
    'saved',       (select count(distinct mt.tender_codigo) from public.matches mt
                      join public.tenders t on t.codigo = mt.tender_codigo
                      where mt.org_id = (select id from o) and t.fecha_cierre > now()
                        and mt.status in ('saved', 'preparing', 'submitted')),
    'saved_filtered', (select count(*) from per_tender where tracked),
    'saved_limit', public.org_limit((select id from o), 'saved'),
    'urgent',      (select count(*) from per_tender where not dismissed and fecha_cierre < now() + interval '48 hours')
  );
$$;

-- Resumen por perfil (barra de filtros y página de perfiles)
create or replace function public.profile_overview()
returns table (id uuid, name text, active boolean, open bigint, new_today bigint, tracked bigint, best_score real)
language sql stable security definer set search_path = '' as $$
  select w.id, w.name, w.active,
         count(distinct mt.tender_codigo) filter (where mt.status in ('new', 'seen')),
         count(distinct mt.tender_codigo) filter (where mt.created_at >=
           date_trunc('day', now() at time zone 'America/Santiago') at time zone 'America/Santiago'),
         count(distinct mt.tender_codigo) filter (where mt.status in ('saved', 'preparing', 'submitted')),
         max(mt.score)
  from public.watch_profiles w
  left join public.matches mt on mt.profile_id = w.id
    and exists (select 1 from public.tenders t where t.codigo = mt.tender_codigo and t.fecha_cierre > now())
  where w.org_id = public.my_org_id()
  group by w.id, w.name, w.active, w.created_at
  order by w.created_at;
$$;

-- Cambiar el estado de una licitación para toda la organización
create or replace function public.set_tender_status(p_codigo text, p_status text)
returns void language plpgsql security invoker set search_path = '' as $$
begin
  if p_status not in ('new', 'seen', 'saved', 'preparing', 'submitted', 'won', 'lost', 'dismissed') then
    raise exception 'estado inválido';
  end if;
  update public.matches
     set status = p_status::public.match_status,
         user_feedback = case p_status when 'dismissed' then -1 when 'saved' then 1 else user_feedback end
   where tender_codigo = p_codigo and org_id = public.my_org_id();
end $$;

-- El cupo de seguimiento cuenta licitaciones distintas (no coincidencias por perfil)
create or replace function public.enforce_saved_limit()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_limit int := public.org_limit(new.org_id, 'saved');
  v_active int;
begin
  if v_limit < 0
     or new.status not in ('saved', 'preparing', 'submitted')
     or old.status in ('saved', 'preparing', 'submitted') then
    return new;
  end if;
  select count(distinct m.tender_codigo) into v_active
  from public.matches m join public.tenders t on t.codigo = m.tender_codigo
  where m.org_id = new.org_id and m.tender_codigo <> new.tender_codigo
    and m.status in ('saved', 'preparing', 'submitted') and t.fecha_cierre > now();
  if v_active >= v_limit then
    raise exception 'PLAN_LIMIT:saved' using hint = 'Tu plan permite ' || v_limit || ' licitaciones abiertas en seguimiento.';
  end if;
  return new;
end $$;

revoke execute on function public.panel_feed(uuid, text[], text, integer) from public, anon;
revoke execute on function public.panel_stats(uuid) from public, anon;
revoke execute on function public.profile_overview() from public, anon;
revoke execute on function public.set_tender_status(text, text) from public, anon;
grant execute on function public.panel_feed(uuid, text[], text, integer), public.panel_stats(uuid),
                         public.profile_overview(), public.set_tender_status(text, text) to authenticated;

create index if not exists matches_profile_idx on public.matches (profile_id, tender_codigo);
create index if not exists matches_org_tender_idx on public.matches (org_id, tender_codigo);
