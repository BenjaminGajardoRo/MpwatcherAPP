-- ============================================================================
-- MPWatcher · Correcciones de la auditoría (2026-12-03). No borra datos históricos.
-- ============================================================================

-- 1) El estado (siguiendo, descartada…) es de la EMPRESA, no de cada perfil.
--    matches.status queda como copia sincronizada; la fuente es org_tender_status.
create table if not exists public.org_tender_status (
  org_id        uuid not null references public.organizations (id) on delete cascade,
  tender_codigo text not null references public.tenders (codigo) on delete cascade,
  status        public.match_status not null,
  updated_by    uuid references auth.users (id) on delete set null,
  updated_at    timestamptz not null default now(),
  primary key (org_id, tender_codigo)
);
create index if not exists org_tender_status_tender_idx on public.org_tender_status (tender_codigo);
alter table public.org_tender_status enable row level security;
drop policy if exists ots_member_select on public.org_tender_status;
create policy ots_member_select on public.org_tender_status for select to authenticated using (public.is_org_member(org_id));
revoke all on public.org_tender_status from anon;
revoke insert, update, delete, truncate on public.org_tender_status from authenticated;

insert into public.org_tender_status (org_id, tender_codigo, status)
select distinct on (org_id, tender_codigo) org_id, tender_codigo, status
from public.matches where status <> 'new'
order by org_id, tender_codigo, array_position(array['submitted','preparing','saved','won','lost','dismissed','seen'], status::text)
on conflict do nothing;

-- Una coincidencia nueva hereda el estado que la empresa ya le dio a esa licitación
create or replace function public.inherit_tender_status()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  select s.status into new.status from public.org_tender_status s
   where s.org_id = new.org_id and s.tender_codigo = new.tender_codigo;
  new.status := coalesce(new.status, 'new'::public.match_status);
  return new;
end $$;
revoke execute on function public.inherit_tender_status() from public, anon, authenticated;
drop trigger if exists matches_inherit_status on public.matches;
create trigger matches_inherit_status before insert on public.matches
  for each row execute function public.inherit_tender_status();
drop trigger if exists matches_saved_limit on public.matches;   -- el cupo se valida en set_tender_status
drop policy if exists matches_member_update on public.matches;
revoke update on public.matches from authenticated;
revoke update (status, user_feedback) on public.matches from authenticated;

create or replace function public.set_tender_status(p_codigo text, p_status text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_org uuid := public.my_org_id();
  v_limit int;
begin
  if v_org is null or auth.uid() is null then raise exception 'forbidden'; end if;
  if p_status not in ('new', 'seen', 'saved', 'preparing', 'submitted', 'won', 'lost', 'dismissed') then
    raise exception 'estado inválido';
  end if;
  if not exists (select 1 from public.tenders where codigo = p_codigo) then raise exception 'Licitación no encontrada'; end if;
  if p_status in ('saved', 'preparing', 'submitted') then
    perform pg_advisory_xact_lock(hashtext(v_org::text));   -- dos clics a la vez no saltan el cupo
    v_limit := public.org_limit(v_org, 'saved');
    if v_limit >= 0 and (select count(*) from public.org_tender_status s join public.tenders t on t.codigo = s.tender_codigo
         where s.org_id = v_org and s.tender_codigo <> p_codigo and s.status in ('saved', 'preparing', 'submitted')
           and t.fecha_cierre > now()) >= v_limit then
      raise exception 'PLAN_LIMIT:saved' using hint = 'Tu plan permite ' || v_limit || ' licitaciones abiertas en seguimiento.';
    end if;
  end if;
  insert into public.org_tender_status (org_id, tender_codigo, status, updated_by)
  values (v_org, p_codigo, p_status::public.match_status, auth.uid())
  on conflict (org_id, tender_codigo) do update set status = excluded.status, updated_by = excluded.updated_by, updated_at = now();
  update public.matches
     set status = p_status::public.match_status,
         user_feedback = case p_status when 'dismissed' then -1 when 'saved' then 1 else user_feedback end
   where tender_codigo = p_codigo and org_id = v_org;
end $$;

-- Abrir una ficha: pasa de "nueva" a "vista" en todos los perfiles, sin tocar otros estados
create or replace function public.mark_tender_seen(p_codigo text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_org uuid := public.my_org_id();
begin
  if v_org is null or auth.uid() is null then raise exception 'forbidden'; end if;
  if not exists (select 1 from public.matches where org_id = v_org and tender_codigo = p_codigo and status = 'new') then return; end if;
  insert into public.org_tender_status (org_id, tender_codigo, status, updated_by) values (v_org, p_codigo, 'seen', auth.uid())
  on conflict (org_id, tender_codigo) do update set status = 'seen', updated_at = now() where public.org_tender_status.status = 'new';
  update public.matches set status = 'seen' where org_id = v_org and tender_codigo = p_codigo and status = 'new';
end $$;
revoke execute on function public.set_tender_status(text, text), public.mark_tender_seen(text) from public, anon;
grant execute on function public.set_tender_status(text, text), public.mark_tender_seen(text) to authenticated;

-- 2) Panel
create or replace function public.panel_feed(
  p_profile uuid default null, p_statuses text[] default array['new', 'seen'],
  p_order text default 'score', p_limit integer default 60)
returns table (codigo text, score real, score_detail jsonb, status text, is_new boolean,
               profiles jsonb, matched_at timestamptz, tender jsonb)
language sql stable security definer set search_path = '' as $$
  with o as (select public.my_org_id() as id),
  m as (
    select mt.tender_codigo, mt.score, mt.score_detail, mt.status, mt.created_at, mt.profile_id, w.name as profile_name
    from public.matches mt join public.watch_profiles w on w.id = mt.profile_id
    where mt.org_id = (select id from o) and (p_profile is null or mt.profile_id = p_profile)
    union all
    -- seguidas o descartadas que ya no tienen perfil (perfil borrado o editado)
    select s.tender_codigo, 0::real, '{}'::jsonb, s.status, s.updated_at, null::uuid, null::text
    from public.org_tender_status s
    where p_profile is null and s.org_id = (select id from o)
      and s.status in ('saved', 'preparing', 'submitted', 'dismissed')
      and not exists (select 1 from public.matches x where x.org_id = s.org_id and x.tender_codigo = s.tender_codigo)
  ),
  g as (
    select m.tender_codigo, max(m.score) as score,
           (array_agg(m.score_detail order by m.score desc))[1] as score_detail,
           (array_agg(m.status::text order by array_position(
              array['submitted', 'preparing', 'saved', 'won', 'lost', 'dismissed', 'seen', 'new'], m.status::text)))[1] as status,
           bool_or(m.status = 'new') as is_new,
           coalesce(jsonb_agg(distinct jsonb_build_object('id', m.profile_id, 'name', m.profile_name))
                    filter (where m.profile_id is not null), '[]'::jsonb) as profiles,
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
  where t.fecha_cierre > now() and t.estado = 5 and g.status = any (p_statuses)
  order by
    case when p_order = 'cierre' then extract(epoch from t.fecha_cierre) end asc,
    case when p_order = 'recientes' then extract(epoch from g.matched_at) end desc,
    g.score desc
  limit least(greatest(coalesce(p_limit, 60), 1), 300);
$$;

create or replace function public.panel_stats(p_profile uuid default null)
returns jsonb language sql stable security definer set search_path = '' as $$
  with o as (select public.my_org_id() as id),
  per_tender as (
    select mt.tender_codigo, min(t.fecha_cierre) as fecha_cierre, max(mt.created_at) as created_at,
           bool_or(mt.status in ('saved', 'preparing', 'submitted')) as tracked,
           bool_or(mt.status in ('new', 'seen')) as pendiente
    from public.matches mt join public.tenders t on t.codigo = mt.tender_codigo
    where mt.org_id = (select id from o) and t.fecha_cierre > now() and t.estado = 5
      and (p_profile is null or mt.profile_id = p_profile)
    group by 1
  ),
  saved as (
    select s.tender_codigo, t.fecha_cierre from public.org_tender_status s join public.tenders t on t.codigo = s.tender_codigo
    where s.org_id = (select id from o) and t.fecha_cierre > now() and t.estado = 5 and s.status in ('saved', 'preparing', 'submitted')
  )
  select jsonb_build_object(
    'profiles',    (select count(*) from public.watch_profiles w where w.org_id = (select id from o)),
    'open',        (select count(*) from per_tender where pendiente and not tracked),
    'new_today',   (select count(*) from per_tender where pendiente and not tracked
                      and created_at >= date_trunc('day', now() at time zone 'America/Santiago') at time zone 'America/Santiago'),
    'saved',       (select count(*) from saved),
    'saved_filtered', case when p_profile is null then (select count(*) from saved) else (select count(*) from per_tender where tracked) end,
    'saved_limit', public.org_limit((select id from o), 'saved'),
    'urgent',      (select count(*) from (
                      select tender_codigo from per_tender where (tracked or pendiente) and fecha_cierre < now() + interval '48 hours'
                      union
                      select tender_codigo from saved where p_profile is null and fecha_cierre < now() + interval '48 hours') u)
  );
$$;

create or replace function public.profile_overview()
returns table (id uuid, name text, active boolean, open bigint, new_today bigint, tracked bigint, best_score real)
language sql stable security definer set search_path = '' as $$
  select w.id, w.name, w.active,
         count(distinct mt.tender_codigo) filter (where mt.status in ('new', 'seen')),
         count(distinct mt.tender_codigo) filter (where mt.status in ('new', 'seen') and mt.created_at >=
           date_trunc('day', now() at time zone 'America/Santiago') at time zone 'America/Santiago'),
         count(distinct mt.tender_codigo) filter (where mt.status in ('saved', 'preparing', 'submitted')),
         max(mt.score)
  from public.watch_profiles w
  left join public.matches mt on mt.profile_id = w.id
    and exists (select 1 from public.tenders t where t.codigo = mt.tender_codigo and t.fecha_cierre > now() and t.estado = 5)
  where w.org_id = public.my_org_id()
  group by w.id, w.name, w.active, w.created_at
  order by w.created_at;
$$;

create or replace function public.tool_followed_tenders()
returns jsonb language sql stable security invoker set search_path = '' as $$
  select coalesce(jsonb_agg(x order by x.fecha_cierre), '[]'::jsonb) from (
    select t.codigo, t.nombre, t.organismo_nombre, t.estado_nombre, t.fecha_cierre, s.status::text as estado_seguimiento
    from public.org_tender_status s join public.tenders t on t.codigo = s.tender_codigo
    where s.status in ('saved', 'preparing', 'submitted')
  ) x;
$$;

create or replace function public.enqueue_watcher_tasks()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform pgmq.send('agent_tasks', jsonb_build_object('kind', 'watcher', 'org_id', s.org_id, 'event_id', new.id))
  from public.org_tender_status s
  where s.tender_codigo = new.tender_codigo and s.status in ('saved', 'preparing', 'submitted');
  return new;
end $$;

-- Reemplazos puntuales en funciones largas (falla si el texto esperado no está)
create or replace function pg_temp.patch(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if position(p_new in d) > 0 then return; end if;
  if position(p_old in d) = 0 then raise exception 'patch: texto no encontrado en %', p_fn; end if;
  execute replace(d, p_old, p_new);
end $$;

select pg_temp.patch('public.export_my_data()',
 $o$'estado', mt.status, 'puntaje', mt.score, 'fecha', mt.created_at))
                          from public.matches mt where mt.org_id in (select org_id from my_orgs) and mt.status not in ('new', 'seen'))$o$,
 $n$'estado', mt.status, 'fecha', mt.updated_at))
                          from public.org_tender_status mt where mt.org_id in (select org_id from my_orgs) and mt.status not in ('new', 'seen'))$n$);
select pg_temp.patch('public.api_call(uuid,text,jsonb)',
 'from public.matches m join public.tenders t on t.codigo = m.tender_codigo
              where m.org_id = p_org',
 'from public.org_tender_status m join public.tenders t on t.codigo = m.tender_codigo
              where m.org_id = p_org');

-- 3) Editar un perfil recalcula: actualiza puntajes y quita lo que ya no calza
select pg_temp.patch('public.match_profile(uuid)',
 '  with abiertas as (',
 '  delete from public.matches m using public.tenders t
   where m.profile_id = wp.id and t.codigo = m.tender_codigo and t.estado = 5 and t.fecha_cierre > now()
     and not exists (select 1 from public.compute_match(wp, m.tender_codigo) r where r.score >= wp.min_score);
  update public.matches m set score = r.score, score_detail = r.detail
    from (select x.id, c.score, c.detail from public.matches x
          join public.tenders t on t.codigo = x.tender_codigo and t.estado = 5 and t.fecha_cierre > now()
          cross join lateral public.compute_match(wp, x.tender_codigo) c where x.profile_id = wp.id) r
   where m.id = r.id and m.score is distinct from r.score;

  with abiertas as (');
revoke execute on function public.match_profile(uuid) from public, anon, authenticated;

-- 4) Un solo aviso por empresa y licitación (aunque calce con varios perfiles) y nunca por descartadas
select pg_temp.patch('public.upsert_match(public.watch_profiles,text,boolean)',
 'if p_notify then',
 'if p_notify
     and not exists (select 1 from public.matches o where o.org_id = p_profile.org_id and o.tender_codigo = p_codigo and o.id <> v_id)
     and not exists (select 1 from public.org_tender_status s where s.org_id = p_profile.org_id and s.tender_codigo = p_codigo and s.status <> ''new'') then');
-- Volver a resumir no borra el vector de significado
select pg_temp.patch('public.save_tender_ai(text,text,text,jsonb,text)',
 'embedding = excluded.embedding', 'embedding = coalesce(excluded.embedding, public.tender_ai.embedding)');

-- 5) Seguridad
revoke all on public.mv_competition from anon, authenticated;
revoke all on public.rubro_catalog from anon;
revoke execute on function public.is_org_member(uuid), public.is_org_admin(uuid) from public, anon;
grant execute on function public.is_org_member(uuid), public.is_org_admin(uuid) to authenticated, service_role;
revoke execute on function public.org_plan_code(uuid), public.has_feature(uuid, text), public.org_limit(uuid, text) from public, anon, authenticated;
grant execute on function public.org_plan_code(uuid), public.has_feature(uuid, text), public.org_limit(uuid, text) to service_role;
-- Los datos de la empresa (incluido el RUT) solo se cambian desde el servidor
revoke insert, update, delete on public.organizations from authenticated, anon;
-- El historial del chat lo escribe solo el servidor; el usuario puede calificar respuestas y borrar sus hilos
revoke insert, update on public.chat_messages, public.chat_threads from authenticated, anon;
grant update (feedback) on public.chat_messages to authenticated;

-- Plan Gratis: resumen de mercado (3 filas) también por API directa
create or replace function public.market_row_cap()
returns integer language sql stable security definer set search_path = '' as $$
  select case when public.has_feature(public.my_org_id(), 'market_intel') then 25 else 3 end;
$$;
revoke execute on function public.market_row_cap() from public, anon, authenticated;
do $$
declare f text;
begin
  foreach f in array array['tool_competitors(text,text,integer)', 'tool_key_buyers(text,text,integer)', 'tool_similar_awarded(text,text,integer)'] loop
    perform pg_temp.patch(('public.' || f)::regprocedure, 'least(coalesce(p_limit, 10), 25)',
                          'least(greatest(coalesce(p_limit, 10), 1), public.market_row_cap())');
  end loop;
end $$;
select pg_temp.patch('public.tool_tender_bids(text)',
 'from public.hist_bids b left join public.bidders d on d.rut = b.rut where b.tender_codigo = (select codigo from t)),',
 'from public.hist_bids b left join public.bidders d on d.rut = b.rut where b.tender_codigo = (select codigo from t)
                  and (public.market_row_cap() > 3 or b.gano or b.rut = (select rut from me))),');

-- Devuelve un mensaje de la cuota cuando la IA falla
create or replace function public.refund_quota(p_org uuid, p_metric text)
returns void language sql security definer set search_path = '' as $$
  update public.usage_counters set value = greatest(value - 1, 0)
   where org_id = p_org and metric = p_metric and period = to_char(now() at time zone 'America/Santiago', 'YYYY-MM');
$$;
revoke execute on function public.refund_quota(uuid, text) from public, anon, authenticated;
grant execute on function public.refund_quota(uuid, text) to service_role;

-- 6) Operación
select pg_temp.patch('public.radar_data(uuid,text[])',
 'select count(distinct t.codigo) from public.tenders t join public.tender_items i on i.tender_codigo = t.codigo
                 where t.estado = 5 and t.fecha_cierre > now() and left(i.categoria_codigo, 4) = any (p_rubros)',
 'select count(*) from public.tenders t where t.estado = 5 and t.fecha_cierre > now()
                 and exists (select 1 from public.tender_items i where i.tender_codigo = t.codigo and left(i.categoria_codigo, 4) = any (p_rubros))');

-- Ejecuciones que nunca terminaron → error visible
create or replace function public.close_hung_runs()
returns void language sql security definer set search_path = '' as $$
  update public.ingest_runs set ok = false, finished_at = now(), error = 'No terminó (tiempo agotado)'
   where ok is null and started_at < now() - interval '10 minutes';
$$;
-- Licitaciones ya cerradas que siguen como "Publicada" → volver a pedir su ficha
create or replace function public.requeue_stale_tenders()
returns integer language sql security definer set search_path = '' as $$
  with s as (select codigo from public.tenders where estado = 5 and fecha_cierre < now() - interval '2 days'
             order by fecha_cierre desc limit 200),
  q as (select pgmq.send('tender_detail', jsonb_build_object('codigo', codigo)) from s)
  select count(*)::int from q;
$$;
revoke execute on function public.close_hung_runs(), public.requeue_stale_tenders() from public, anon, authenticated;
select cron.schedule('close-hung-runs', '*/15 * * * *', $$ select public.close_hung_runs() $$);
select cron.schedule('requeue-stale', '37 5 * * *', $$ select public.requeue_stale_tenders() $$);

-- Índices que faltaban en claves foráneas (los que se consultan o se borran en cascada)
create index if not exists push_subscriptions_user_idx on public.push_subscriptions (user_id);
create index if not exists alerts_sent_user_idx on public.alerts_sent (user_id);
create index if not exists api_keys_org_idx on public.api_keys (org_id);
create index if not exists matches_tender_idx on public.matches (tender_codigo);
