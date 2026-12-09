-- ============================================================================
-- MPWatcher · RPCs basadas en auth.uid() para que las páginas no tengan que
-- esperar a conocer la organización antes de consultar (menos viajes a la BD).
-- ============================================================================

-- Organización del usuario actual (la primera de la que es miembro)
create or replace function public.my_org_id()
returns uuid language sql stable security definer set search_path = '' as $$
  select m.org_id from public.memberships m where m.user_id = auth.uid() order by m.created_at limit 1;
$$;

-- Cuota del plan del usuario actual
create or replace function public.my_limit(p_key text)
returns integer language sql stable security definer set search_path = '' as $$
  select public.org_limit(public.my_org_id(), p_key);
$$;

-- Resumen del panel en una sola consulta
create or replace function public.panel_stats()
returns jsonb language sql stable security definer set search_path = '' as $$
  with o as (select public.my_org_id() as id),
  m as (
    select mt.status, t.fecha_cierre
    from public.matches mt
    join public.tenders t on t.codigo = mt.tender_codigo
    where mt.org_id = (select id from o)
  )
  select jsonb_build_object(
    'profiles',  (select count(*) from public.watch_profiles w where w.org_id = (select id from o)),
    'open',      (select count(*) from m where status in ('new', 'seen') and fecha_cierre > now()),
    'saved',     (select count(*) from m where status = 'saved'),
    'urgent',    (select count(*) from m where status in ('new', 'seen', 'saved')
                    and fecha_cierre > now() and fecha_cierre < now() + interval '48 hours'),
    'used',      coalesce((select u.value from public.usage_counters u
                   where u.org_id = (select id from o) and u.metric = 'matches'
                     and u.period = to_char(now() at time zone 'America/Santiago', 'YYYY-MM')), 0),
    'limit',     public.org_limit((select id from o), 'matches_per_month')
  );
$$;

revoke execute on function public.my_org_id() from public, anon;
revoke execute on function public.my_limit(text) from public, anon;
revoke execute on function public.panel_stats() from public, anon;
grant execute on function public.my_org_id(), public.my_limit(text), public.panel_stats() to authenticated;
