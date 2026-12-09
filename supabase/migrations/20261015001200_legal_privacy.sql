-- ============================================================================
-- MPWatcher · Cumplimiento legal y privacidad
--  - Registro de aceptación de documentos legales (versión + fecha)
--  - Analítica propia sin cookies, con exclusión voluntaria
--  - Minimización de datos y protección de personas naturales en el directorio
--  - Derechos del titular: exportación de datos
--  - Retención: limpieza periódica de registros operativos
-- ============================================================================

-- ---------------------------------------------------------------------------
-- Aceptación de documentos legales
-- ---------------------------------------------------------------------------
create table if not exists public.legal_acceptances (
  id           bigint generated always as identity primary key,
  user_id      uuid not null references auth.users (id) on delete cascade,
  document     text not null,          -- terminos | privacidad | reembolsos
  version      text not null,
  accepted_at  timestamptz not null default now(),
  unique (user_id, document, version)
);
alter table public.legal_acceptances enable row level security;
create policy legal_self_select on public.legal_acceptances for select to authenticated
  using (user_id = (select auth.uid()));
create policy legal_self_insert on public.legal_acceptances for insert to authenticated
  with check (user_id = (select auth.uid()));

-- Alta de usuario: además registra la aceptación enviada en el formulario de registro
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_org uuid;
begin
  insert into public.profiles (id, full_name)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name'));

  insert into public.organizations (razon_social, created_by)
  values (new.raw_user_meta_data ->> 'company_name', new.id)
  returning id into v_org;

  insert into public.memberships (org_id, user_id, role) values (v_org, new.id, 'owner');
  insert into public.subscriptions (org_id, plan_code, status) values (v_org, 'free', 'active');
  insert into public.notification_prefs (user_id) values (new.id);

  if new.raw_user_meta_data ? 'terms_version' then
    insert into public.legal_acceptances (user_id, document, version)
    values (new.id, 'terminos', new.raw_user_meta_data ->> 'terms_version'),
           (new.id, 'privacidad', new.raw_user_meta_data ->> 'privacy_version')
    on conflict do nothing;
  end if;
  return new;
end $$;

-- ---------------------------------------------------------------------------
-- Minimización: el navegador del usuario no es necesario para enviar notificaciones
-- ---------------------------------------------------------------------------
alter table public.push_subscriptions drop column if exists user_agent;

-- Preferencia de analítica (exclusión voluntaria)
alter table public.profiles add column if not exists analytics_opt_out boolean not null default false;

-- ---------------------------------------------------------------------------
-- Analítica propia: sin cookies, sin IP, sin huella del navegador.
-- Visitantes anónimos: solo ruta y origen. Usuarios: id para métricas de producto.
-- ---------------------------------------------------------------------------
create table if not exists public.analytics_events (
  id          bigint generated always as identity primary key,
  event       text not null,                -- pageview | signup | profile_saved | tender_status …
  path        text,                         -- sin parámetros de búsqueda
  referrer    text,                         -- solo el dominio de origen
  user_id     uuid references auth.users (id) on delete set null,
  props       jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default now()
);
create index if not exists analytics_events_created_idx on public.analytics_events (created_at desc);
create index if not exists analytics_events_event_idx on public.analytics_events (event, created_at desc);
alter table public.analytics_events enable row level security;  -- solo service role

-- Vistas de apoyo para revisar la analítica desde el SQL Editor
create or replace view public.analytics_daily with (security_invoker = true) as
select (created_at at time zone 'America/Santiago')::date as dia, event, count(*) as total,
       count(distinct user_id) as usuarios
from public.analytics_events group by 1, 2;
revoke all on public.analytics_daily from anon, authenticated;

-- ---------------------------------------------------------------------------
-- Directorio de proveedores: las personas naturales (RUT < 50.000.000) no aparecen
-- en la búsqueda por nombre; solo se encuentran ingresando su RUT exacto.
-- ---------------------------------------------------------------------------
create or replace function public.search_suppliers(p_q text, p_limit integer default 8)
returns table (rut text, nombre text, actividad text, comuna text, region text, ocs integer)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_q text := lower(trim(p_q));
  v_digits text := regexp_replace(p_q, '[^0-9kK]', '', 'g');
begin
  if length(v_q) < 3 then return; end if;

  -- RUT completo: coincidencia exacta (también personas naturales: la persona conoce su propio RUT)
  if v_q ~ '^[0-9.\-\s]+[0-9kK]?$' and length(v_digits) >= 8 then
    return query
      select s.rut, s.nombre, s.actividad, s.comuna, s.region, s.ocs from public.suppliers s
      where s.rut = left(upper(v_digits), -1) || '-' || right(upper(v_digits), 1)
      limit 1;
    return;
  end if;
  if v_q ~ '^[0-9.\-\s]+$' then return; end if;  -- RUT incompleto: no se listan coincidencias parciales

  v_q := regexp_replace(translate(v_q, 'áéíóúüñ', 'aeiouun'), '[^a-z0-9 ]', ' ', 'g');
  v_q := regexp_replace(trim(v_q), '\s+', ' ', 'g');
  return query
    select s.rut, s.nombre, s.actividad, s.comuna, s.region, s.ocs from public.suppliers s
    where split_part(s.rut, '-', 1)::bigint >= 50000000          -- solo personas jurídicas
      and (s.nombre_busqueda like '%' || v_q || '%' or s.nombre_busqueda operator(extensions.%) v_q)
    order by (s.nombre_busqueda like v_q || '%') desc,
             (s.nombre_busqueda ~ ('\m' || v_q || '\M')) desc,
             extensions.word_similarity(v_q, s.nombre_busqueda) desc,
             s.ocs desc
    limit p_limit;
end $$;

-- ---------------------------------------------------------------------------
-- Derecho de acceso y portabilidad: todos los datos del usuario en un JSON
-- ---------------------------------------------------------------------------
create or replace function public.export_my_data()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'generado_en', now(),
    'cuenta', (select jsonb_build_object('id', u.id, 'email', u.email, 'creada', u.created_at,
                                         'ultimo_ingreso', u.last_sign_in_at, 'metadatos', u.raw_user_meta_data)
               from auth.users u where u.id = auth.uid()),
    'perfil', (select to_jsonb(p) from public.profiles p where p.id = auth.uid()),
    'organizaciones', (select jsonb_agg(jsonb_build_object('rol', m.role, 'organizacion',
                         to_jsonb(o) - 'supplier_data', 'suscripcion', to_jsonb(s)))
                       from public.memberships m join public.organizations o on o.id = m.org_id
                       left join public.subscriptions s on s.org_id = o.id
                       where m.user_id = auth.uid()),
    'perfiles_busqueda', (select jsonb_agg(to_jsonb(w) - 'embedding') from public.watch_profiles w
                          where w.org_id in (select org_id from public.memberships where user_id = auth.uid())),
    'licitaciones_seguidas_o_descartadas', (select jsonb_agg(jsonb_build_object('licitacion', mt.tender_codigo,
                          'estado', mt.status, 'puntaje', mt.score, 'fecha', mt.created_at))
                          from public.matches mt
                          where mt.org_id in (select org_id from public.memberships where user_id = auth.uid())
                            and mt.status not in ('new', 'seen')),
    'preferencias_notificacion', (select to_jsonb(n) from public.notification_prefs n where n.user_id = auth.uid()),
    'dispositivos_push', (select count(*) from public.push_subscriptions ps where ps.user_id = auth.uid()),
    'avisos_enviados', (select jsonb_agg(jsonb_build_object('canal', a.channel, 'fecha', a.sent_at))
                        from public.alerts_sent a where a.user_id = auth.uid()),
    'aceptaciones_legales', (select jsonb_agg(jsonb_build_object('documento', l.document, 'version', l.version,
                             'fecha', l.accepted_at)) from public.legal_acceptances l where l.user_id = auth.uid()),
    'eventos_analitica', (select count(*) from public.analytics_events e where e.user_id = auth.uid())
  );
$$;
revoke execute on function public.export_my_data() from public, anon;
grant execute on function public.export_my_data() to authenticated;

-- ---------------------------------------------------------------------------
-- Retención de datos operativos
-- ---------------------------------------------------------------------------
create or replace function public.purge_old_records()
returns void language plpgsql security definer set search_path = '' as $$
begin
  delete from public.analytics_events where created_at < now() - interval '13 months';
  delete from public.ingest_runs where started_at < now() - interval '30 days';
  delete from public.supplier_lookups where fetched_at < now() - interval '90 days';
  delete from cron.job_run_details where end_time < now() - interval '7 days';
end $$;
revoke execute on function public.purge_old_records() from public, anon, authenticated;
select cron.schedule('purge-old-records', '23 4 * * *', $$ select public.purge_old_records() $$);
