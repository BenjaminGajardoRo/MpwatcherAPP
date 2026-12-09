-- ============================================================================
-- MPWatcher · Fase B: seguimiento de estados, adjudicaciones, agente Vigía,
-- bandeja de novedades y notificaciones push.
-- Diseñado para el plan gratuito de Supabase (500 MB): solo se siguen licitaciones
-- ya registradas y se liberan datos pesados de las finalizadas.
-- ============================================================================
select pgmq.create('agent_tasks');

-- ---------------------------------------------------------------------------
-- Eventos y adjudicaciones
-- ---------------------------------------------------------------------------
create table if not exists public.tender_events (
  id             bigint generated always as identity primary key,
  tender_codigo  text not null references public.tenders (codigo) on delete cascade,
  kind           text not null,            -- estado | adjudicacion
  before         jsonb,
  after          jsonb,
  detected_at    timestamptz not null default now()
);
create index if not exists tender_events_tender_idx on public.tender_events (tender_codigo, detected_at desc);
alter table public.tender_events enable row level security;
create policy tender_events_auth_select on public.tender_events for select to authenticated using (true);

create table if not exists public.tender_awards (
  tender_codigo     text not null references public.tenders (codigo) on delete cascade,
  correlativo       integer not null,
  rut_proveedor     text,
  nombre_proveedor  text,
  cantidad          numeric,
  monto_unitario    numeric,
  monto_total       numeric generated always as (coalesce(cantidad, 0) * coalesce(monto_unitario, 0)) stored,
  primary key (tender_codigo, correlativo)
);
create index if not exists tender_awards_rut_idx on public.tender_awards (rut_proveedor);
alter table public.tender_awards enable row level security;
create policy tender_awards_auth_select on public.tender_awards for select to authenticated using (true);

alter table public.tenders
  add column if not exists numero_oferentes integer,
  add column if not exists url_acta text;

-- ---------------------------------------------------------------------------
-- Bandeja de novedades (resultados de los agentes)
-- ---------------------------------------------------------------------------
create table if not exists public.insights (
  id             bigint generated always as identity primary key,
  org_id         uuid not null references public.organizations (id) on delete cascade,
  kind           text not null,             -- watcher | daily | post_mortem | bases | radar
  title          text not null,
  body           text not null,
  severity       text not null default 'info' check (severity in ('info', 'importante', 'urgente')),
  tender_codigo  text references public.tenders (codigo) on delete set null,
  refs           jsonb not null default '{}'::jsonb,
  read_at        timestamptz,
  created_at     timestamptz not null default now()
);
create index if not exists insights_org_idx on public.insights (org_id, created_at desc);
alter table public.insights enable row level security;
create policy insights_member_select on public.insights for select to authenticated using (public.is_org_member(org_id));
create policy insights_member_update on public.insights for update to authenticated
  using (public.is_org_member(org_id)) with check (public.is_org_member(org_id));
revoke update on public.insights from authenticated;
grant update (read_at) on public.insights to authenticated;

-- Avisos enviados: ahora también por novedad
alter table public.alerts_sent alter column match_id drop not null;
alter table public.alerts_sent add column if not exists insight_id bigint references public.insights (id) on delete cascade;
alter table public.alerts_sent drop constraint if exists alerts_sent_match_id_user_id_channel_key;
create unique index if not exists alerts_sent_match_uidx on public.alerts_sent (match_id, user_id, channel) where match_id is not null;
create unique index if not exists alerts_sent_insight_uidx on public.alerts_sent (insight_id, user_id, channel) where insight_id is not null;

-- ---------------------------------------------------------------------------
-- Ingesta: listas por estado (solo licitaciones ya registradas)
-- ---------------------------------------------------------------------------
create or replace function public.ingest_state_list(p_items jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_changed int := 0;
begin
  with incoming as (
    select x ->> 'CodigoExterno' as codigo, (x ->> 'CodigoEstado')::smallint as estado
    from jsonb_array_elements(p_items) x
  ),
  changed as (
    select i.codigo from incoming i join public.tenders t on t.codigo = i.codigo
    where t.estado is distinct from i.estado
  ),
  sent as (select pgmq.send('tender_detail', jsonb_build_object('codigo', codigo)) from changed)
  select count(*) into v_changed from sent;
  return jsonb_build_object('received', jsonb_array_length(p_items), 'changed', v_changed);
end $$;

-- Detalle: registra cambios de estado y adjudicaciones como eventos
create or replace function public.ingest_detail(p jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_codigo text := p ->> 'CodigoExterno';
  v_hash text;
  v_old public.tenders;
  v_estado smallint := (p ->> 'CodigoEstado')::smallint;
  v_enqueued boolean := false;
  v_had_awards boolean;
  v_awards int;
begin
  v_hash := md5(coalesce(p ->> 'Nombre', '') || coalesce(p ->> 'Descripcion', '') || coalesce((p -> 'Items')::text, ''));
  select * into v_old from public.tenders where codigo = v_codigo;
  select exists (select 1 from public.tender_awards where tender_codigo = v_codigo) into v_had_awards;

  insert into public.tenders as t (
    codigo, nombre, descripcion, estado, estado_nombre, tipo,
    organismo_codigo, organismo_nombre, unidad_nombre, region, comuna,
    monto_estimado, moneda, fecha_publicacion, fecha_cierre, fecha_adjudicacion,
    numero_oferentes, url_acta, raw, content_hash, detail_fetched_at
  ) values (
    v_codigo, p ->> 'Nombre', p ->> 'Descripcion', v_estado, p ->> 'Estado', nullif(trim(p ->> 'Tipo'), ''),
    p -> 'Comprador' ->> 'CodigoOrganismo', trim(p -> 'Comprador' ->> 'NombreOrganismo'), trim(p -> 'Comprador' ->> 'NombreUnidad'),
    nullif(trim(p -> 'Comprador' ->> 'RegionUnidad'), ''), nullif(trim(p -> 'Comprador' ->> 'ComunaUnidad'), ''),
    nullif(p ->> 'MontoEstimado', '')::numeric, p ->> 'Moneda',
    public.mp_ts(p -> 'Fechas' ->> 'FechaPublicacion'), public.mp_ts(p -> 'Fechas' ->> 'FechaCierre'),
    coalesce(public.mp_ts(p -> 'Adjudicacion' ->> 'Fecha'), public.mp_ts(p -> 'Fechas' ->> 'FechaAdjudicacion')),
    nullif(p -> 'Adjudicacion' ->> 'NumeroOferentes', '')::int, p -> 'Adjudicacion' ->> 'UrlActa',
    p, v_hash, now()
  )
  on conflict (codigo) do update set
    nombre = excluded.nombre, descripcion = excluded.descripcion, estado = excluded.estado,
    estado_nombre = excluded.estado_nombre, tipo = excluded.tipo,
    organismo_codigo = excluded.organismo_codigo, organismo_nombre = excluded.organismo_nombre,
    unidad_nombre = excluded.unidad_nombre, region = excluded.region, comuna = excluded.comuna,
    monto_estimado = excluded.monto_estimado, moneda = excluded.moneda,
    fecha_publicacion = excluded.fecha_publicacion, fecha_cierre = excluded.fecha_cierre,
    fecha_adjudicacion = excluded.fecha_adjudicacion, numero_oferentes = excluded.numero_oferentes,
    url_acta = excluded.url_acta, raw = excluded.raw, content_hash = excluded.content_hash,
    detail_fetched_at = excluded.detail_fetched_at;

  delete from public.tender_items where tender_codigo = v_codigo;
  insert into public.tender_items (tender_codigo, correlativo, unspsc, categoria_codigo, categoria,
                                   nombre_producto, descripcion, cantidad, unidad)
  select v_codigo, (i ->> 'Correlativo')::int, i ->> 'CodigoProducto', i ->> 'CodigoCategoria',
         i ->> 'Categoria', i ->> 'NombreProducto', i ->> 'Descripcion',
         nullif(i ->> 'Cantidad', '')::numeric, i ->> 'UnidadMedida'
  from jsonb_array_elements(coalesce(p -> 'Items' -> 'Listado', '[]'::jsonb)) i
  on conflict do nothing;

  -- Adjudicaciones por ítem
  delete from public.tender_awards where tender_codigo = v_codigo;
  insert into public.tender_awards (tender_codigo, correlativo, rut_proveedor, nombre_proveedor, cantidad, monto_unitario)
  select v_codigo, (i ->> 'Correlativo')::int,
         nullif(trim(i -> 'Adjudicacion' ->> 'RutProveedor'), ''), nullif(trim(i -> 'Adjudicacion' ->> 'NombreProveedor'), ''),
         nullif(i -> 'Adjudicacion' ->> 'Cantidad', '')::numeric, nullif(i -> 'Adjudicacion' ->> 'MontoUnitario', '')::numeric
  from jsonb_array_elements(coalesce(p -> 'Items' -> 'Listado', '[]'::jsonb)) i
  where jsonb_typeof(i -> 'Adjudicacion') = 'object' and nullif(trim(i -> 'Adjudicacion' ->> 'RutProveedor'), '') is not null
  on conflict do nothing;
  get diagnostics v_awards = row_count;

  -- Eventos (solo si la licitación ya era conocida)
  if v_old.codigo is not null and v_old.estado is distinct from v_estado then
    insert into public.tender_events (tender_codigo, kind, before, after)
    values (v_codigo, 'estado', jsonb_build_object('estado', v_old.estado, 'nombre', v_old.estado_nombre),
            jsonb_build_object('estado', v_estado, 'nombre', p ->> 'Estado'));
  end if;
  if v_awards > 0 and not v_had_awards and v_old.codigo is not null then
    insert into public.tender_events (tender_codigo, kind, after)
    values (v_codigo, 'adjudicacion', jsonb_build_object(
      'oferentes', nullif(p -> 'Adjudicacion' ->> 'NumeroOferentes', '')::int,
      'acta', p -> 'Adjudicacion' ->> 'UrlActa',
      'adjudicados', (select jsonb_agg(jsonb_build_object('rut', rut_proveedor, 'nombre', nombre_proveedor, 'monto', monto_total))
                      from (select rut_proveedor, nombre_proveedor, sum(monto_total) monto_total from public.tender_awards
                            where tender_codigo = v_codigo group by 1, 2 order by 3 desc limit 5) a)));
  end if;

  if v_estado = 5 and v_hash is distinct from v_old.content_hash then
    perform pgmq.send('tender_enrich', jsonb_build_object('codigo', v_codigo));
    v_enqueued := true;
  end if;
  return jsonb_build_object('codigo', v_codigo, 'enrich_enqueued', v_enqueued);
end $$;

-- Cada evento genera una tarea del Vigía por cada organización que sigue la licitación
create or replace function public.enqueue_watcher_tasks()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform pgmq.send('agent_tasks', jsonb_build_object('kind', 'watcher', 'org_id', o.org_id, 'event_id', new.id))
  from (select distinct m.org_id from public.matches m
        where m.tender_codigo = new.tender_codigo and m.status in ('saved', 'preparing', 'submitted')) o;
  return new;
end $$;
drop trigger if exists tender_events_watch on public.tender_events;
create trigger tender_events_watch after insert on public.tender_events
  for each row execute function public.enqueue_watcher_tasks();

-- ---------------------------------------------------------------------------
-- Funciones para los workers (solo service_role)
-- ---------------------------------------------------------------------------
-- Contexto completo para que el Vigía redacte la novedad
create or replace function public.watcher_context(p_event_id bigint, p_org uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'evento', jsonb_build_object('tipo', e.kind, 'antes', e.before, 'despues', e.after, 'detectado', e.detected_at),
    'licitacion', jsonb_build_object('codigo', t.codigo, 'nombre', t.nombre, 'organismo', t.organismo_nombre,
       'region', t.region, 'tipo', t.tipo, 'monto_estimado', t.monto_estimado, 'fecha_cierre', t.fecha_cierre,
       'fecha_adjudicacion', t.fecha_adjudicacion, 'oferentes', t.numero_oferentes, 'url_acta', t.url_acta,
       'resumen', (select a.summary ->> 'resumen' from public.tender_ai a where a.tender_codigo = t.codigo)),
    'adjudicaciones', (select jsonb_agg(jsonb_build_object('item', w.correlativo, 'rut', w.rut_proveedor, 'proveedor', w.nombre_proveedor,
                         'cantidad', w.cantidad, 'monto_unitario', w.monto_unitario, 'monto_total', w.monto_total))
                       from public.tender_awards w where w.tender_codigo = t.codigo),
    'organizacion', jsonb_build_object('nombre', o.razon_social, 'rut', o.rut,
       'gano', exists (select 1 from public.tender_awards w
                       where w.tender_codigo = t.codigo and o.rut is not null
                         and regexp_replace(w.rut_proveedor, '[^0-9kK]', '', 'g') = regexp_replace(o.rut, '[^0-9kK]', '', 'g')))
  )
  from public.tender_events e
  join public.tenders t on t.codigo = e.tender_codigo
  join public.organizations o on o.id = p_org
  where e.id = p_event_id;
$$;

-- Consume cuota de una organización desde los workers
create or replace function public.consume_org_quota(p_org uuid, p_metric text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  v_limit int := public.org_limit(p_org, p_metric);
  v_period text := to_char(now() at time zone 'America/Santiago', 'YYYY-MM');
  v_used int;
begin
  insert into public.usage_counters (org_id, metric, period, value) values (p_org, p_metric, v_period, 0)
  on conflict (org_id, metric, period) do nothing;
  update public.usage_counters set value = value + 1
   where org_id = p_org and metric = p_metric and period = v_period and (v_limit < 0 or value < v_limit)
  returning value into v_used;
  return v_used is not null;
end $$;

-- Destinatarios de un aviso push para una organización, respetando preferencias
create or replace function public.push_targets(p_org uuid)
returns table (user_id uuid, endpoint text, p256dh text, auth text)
language sql stable security definer set search_path = '' as $$
  select ps.user_id, ps.endpoint, ps.p256dh, ps.auth
  from public.memberships m
  join public.push_subscriptions ps on ps.user_id = m.user_id
  left join public.notification_prefs np on np.user_id = m.user_id
  where m.org_id = p_org and coalesce(np.push_enabled, true)
    and not (np.quiet_start is not null and np.quiet_end is not null
             and (now() at time zone 'America/Santiago')::time between np.quiet_start and np.quiet_end);
$$;

-- Resumen diario: organizaciones con coincidencias nuevas en las últimas 24 h
create or replace function public.enqueue_daily_digest()
returns integer language sql security definer set search_path = '' as $$
  with orgs as (
    select m.org_id, count(distinct m.tender_codigo) as nuevas
    from public.matches m join public.tenders t on t.codigo = m.tender_codigo
    where m.created_at > now() - interval '24 hours' and m.status = 'new' and t.fecha_cierre > now()
    group by 1
  ), sent as (
    select pgmq.send('agent_tasks', jsonb_build_object('kind', 'daily', 'org_id', org_id, 'nuevas', nuevas)) from orgs
  )
  select count(*)::int from sent;
$$;

-- Retención en el plan gratuito: liberar datos pesados de licitaciones finalizadas
create or replace function public.slim_finished_tenders()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_raw int; v_emb int;
begin
  update public.tenders set raw = null
   where raw is not null and estado in (6, 7, 8, 18) and coalesce(fecha_adjudicacion, fecha_cierre) < now() - interval '30 days';
  get diagnostics v_raw = row_count;
  update public.tender_ai a set embedding = null
    from public.tenders t
   where a.tender_codigo = t.codigo and a.embedding is not null and t.fecha_cierre < now() - interval '7 days';
  get diagnostics v_emb = row_count;
  return jsonb_build_object('raw_liberados', v_raw, 'embeddings_liberados', v_emb);
end $$;

do $$
declare f text;
begin
  foreach f in array array['ingest_state_list(jsonb)', 'enqueue_watcher_tasks()', 'watcher_context(bigint,uuid)',
                           'consume_org_quota(uuid,text)', 'push_targets(uuid)', 'enqueue_daily_digest()', 'slim_finished_tenders()'] loop
    execute format('revoke execute on function public.%s from public, anon, authenticated', f);
  end loop;
end $$;

-- Novedades sin leer (para el contador del menú)
create or replace function public.unread_insights()
returns integer language sql stable security definer set search_path = '' as $$
  select count(*)::int from public.insights where org_id = public.my_org_id() and read_at is null;
$$;
revoke execute on function public.unread_insights() from public, anon;
grant execute on function public.unread_insights() to authenticated;

-- ---------------------------------------------------------------------------
-- Cron
-- ---------------------------------------------------------------------------
select cron.schedule('mp-track-states', '15 */2 * * *', $$ select public.invoke_function('track-states') $$);
select cron.schedule('agent-worker',   '* * * * *',    $$ select public.invoke_function('agent-worker') $$);
select cron.schedule('dispatch-alerts', '* * * * *',   $$ select public.invoke_function('dispatch-alerts') $$);
-- 08:05 en Chile (UTC-3 en horario de verano; revisar en abril con el cambio de hora)
select cron.schedule('daily-digest', '5 11 * * *', $$ select public.enqueue_daily_digest() $$);
select cron.schedule('slim-tenders', '41 4 * * *', $$ select public.slim_finished_tenders() $$);
