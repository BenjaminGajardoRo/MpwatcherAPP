-- ============================================================================
-- MPWatcher · Límites de planes v2
-- El plan Gratis ya no limita cuántas oportunidades se ven (una herramienta de
-- trabajo diario no puede cortarse a los 30 avisos). Los planes se diferencian
-- por perfiles, palabras clave, seguimiento activo, rapidez y profundidad.
-- ============================================================================
update public.plans set limits = '{"profiles": 2, "keywords": 10, "matches_per_month": -1, "saved": 15, "history_days": 30, "seats": 1}'
 where code = 'free';
update public.plans set limits = '{"profiles": 10, "keywords": 50, "matches_per_month": -1, "saved": -1, "history_days": 1825, "seats": 1}'
 where code = 'pro';
update public.plans set limits = '{"profiles": 30, "keywords": 200, "matches_per_month": -1, "saved": -1, "history_days": 1825, "seats": 5}'
 where code = 'team';

-- Seguimiento: máximo de licitaciones ABIERTAS guardadas/en preparación (las cerradas liberan cupo)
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
  select count(*) into v_active
  from public.matches m join public.tenders t on t.codigo = m.tender_codigo
  where m.org_id = new.org_id and m.id <> new.id
    and m.status in ('saved', 'preparing', 'submitted') and t.fecha_cierre > now();
  if v_active >= v_limit then
    raise exception 'PLAN_LIMIT:saved' using hint = 'Tu plan permite ' || v_limit || ' licitaciones abiertas en seguimiento.';
  end if;
  return new;
end $$;
revoke execute on function public.enforce_saved_limit() from public, anon, authenticated;

drop trigger if exists matches_saved_limit on public.matches;
create trigger matches_saved_limit before update of status on public.matches
  for each row execute function public.enforce_saved_limit();

-- Resumen del panel: se reemplaza el "uso del mes" por indicadores de trabajo diario
create or replace function public.panel_stats()
returns jsonb language sql stable security definer set search_path = '' as $$
  with o as (select public.my_org_id() as id),
  m as (
    select mt.status, mt.created_at, t.fecha_cierre
    from public.matches mt
    join public.tenders t on t.codigo = mt.tender_codigo
    where mt.org_id = (select id from o)
  )
  select jsonb_build_object(
    'profiles',    (select count(*) from public.watch_profiles w where w.org_id = (select id from o)),
    'open',        (select count(*) from m where status in ('new', 'seen') and fecha_cierre > now()),
    'new_today',   (select count(*) from m where fecha_cierre > now()
                      and created_at >= date_trunc('day', now() at time zone 'America/Santiago') at time zone 'America/Santiago'),
    'saved',       (select count(*) from m where status in ('saved', 'preparing', 'submitted') and fecha_cierre > now()),
    'saved_limit', public.org_limit((select id from o), 'saved'),
    'urgent',      (select count(*) from m where status in ('new', 'seen', 'saved')
                      and fecha_cierre > now() and fecha_cierre < now() + interval '48 hours')
  );
$$;
