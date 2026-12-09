-- ============================================================================
-- MPWatcher · Pipeline: colas, ingesta, matching y cron
-- Todas las funciones de este archivo son internas (solo service_role).
-- ============================================================================
create extension if not exists pgmq;
create extension if not exists pg_net with schema extensions;
create extension if not exists pg_cron;

select pgmq.create('tender_detail');   -- códigos a los que hay que pedir detalle
select pgmq.create('tender_enrich');   -- licitaciones a resumir/embeber con Gemini
select pgmq.create('alert_dispatch');  -- matches a notificar

-- ---------------------------------------------------------------------------
-- Wrappers de cola para las Edge Functions (vía RPC)
-- ---------------------------------------------------------------------------
create or replace function public.queue_read(p_queue text, p_vt integer, p_qty integer)
returns table (msg_id bigint, read_ct integer, message jsonb)
language sql security definer set search_path = '' as $$
  select r.msg_id, r.read_ct, r.message from pgmq.read(p_queue, p_vt, p_qty) r;
$$;

create or replace function public.queue_delete(p_queue text, p_msg_ids bigint[])
returns void language sql security definer set search_path = '' as $$
  select pgmq.delete(p_queue, p_msg_ids);
$$;

create or replace function public.queue_metrics()
returns table (queue_name text, queue_length bigint)
language sql security definer set search_path = '' as $$
  select m.queue_name, m.queue_length from pgmq.metrics_all() m;
$$;

-- ---------------------------------------------------------------------------
-- Presupuesto de llamadas a APIs externas (ticket de Mercado Público)
-- ---------------------------------------------------------------------------
create or replace function public.bump_api_usage(p_provider text, p_calls integer)
returns integer language sql security definer set search_path = '' as $$
  insert into public.api_usage (day, provider, calls)
  values ((now() at time zone 'America/Santiago')::date, p_provider, p_calls)
  on conflict (day, provider) do update set calls = public.api_usage.calls + excluded.calls
  returning calls;
$$;

-- Mercado Público entrega fechas en hora local de Chile sin offset
create or replace function public.mp_ts(p text)
returns timestamptz language sql immutable as $$
  select case when nullif(trim(p), '') is null then null
              else (p::timestamp at time zone 'America/Santiago') end;
$$;

-- ---------------------------------------------------------------------------
-- Ingesta: listado (stubs) → encola detalle si es nuevo o cambió de estado
-- p_items: [{CodigoExterno, Nombre, CodigoEstado, FechaCierre}, ...]
-- ---------------------------------------------------------------------------
create or replace function public.ingest_listing(p_items jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_new int := 0;
  v_changed int := 0;
begin
  with incoming as (
    select x ->> 'CodigoExterno' as codigo,
           x ->> 'Nombre' as nombre,
           (x ->> 'CodigoEstado')::smallint as estado,
           public.mp_ts(x ->> 'FechaCierre') as fecha_cierre
    from jsonb_array_elements(p_items) x
    where x ->> 'CodigoExterno' is not null
  ),
  prev as (
    select i.*, t.codigo as existing, t.estado as old_estado
    from incoming i left join public.tenders t on t.codigo = i.codigo
  ),
  upserted as (
    insert into public.tenders as t (codigo, nombre, estado, fecha_cierre)
    select codigo, nombre, estado, fecha_cierre from prev
    on conflict (codigo) do update
      set estado = excluded.estado,
          fecha_cierre = coalesce(excluded.fecha_cierre, t.fecha_cierre)
      where t.estado is distinct from excluded.estado
         or t.fecha_cierre is distinct from coalesce(excluded.fecha_cierre, t.fecha_cierre)
    returning t.codigo
  ),
  to_queue as (
    select p.codigo, (p.existing is null) as is_new
    from prev p
    where p.existing is null or p.old_estado is distinct from p.estado
  ),
  sent as (
    select pgmq.send('tender_detail', jsonb_build_object('codigo', q.codigo)), q.is_new
    from to_queue q
  )
  select count(*) filter (where is_new), count(*) filter (where not is_new)
  into v_new, v_changed from sent;

  return jsonb_build_object('received', jsonb_array_length(p_items), 'new', v_new, 'changed', v_changed);
end $$;

-- ---------------------------------------------------------------------------
-- Ingesta: detalle completo de una licitación
-- ---------------------------------------------------------------------------
create or replace function public.ingest_detail(p jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_codigo text := p ->> 'CodigoExterno';
  v_hash text;
  v_old_hash text;
  v_enqueued boolean := false;
begin
  v_hash := md5(coalesce(p ->> 'Nombre', '') || coalesce(p ->> 'Descripcion', '') ||
                coalesce((p -> 'Items')::text, ''));
  select content_hash into v_old_hash from public.tenders where codigo = v_codigo;

  insert into public.tenders as t (
    codigo, nombre, descripcion, estado, estado_nombre, tipo,
    organismo_codigo, organismo_nombre, unidad_nombre, region, comuna,
    monto_estimado, moneda, fecha_publicacion, fecha_cierre, fecha_adjudicacion,
    raw, content_hash, detail_fetched_at
  ) values (
    v_codigo, p ->> 'Nombre', p ->> 'Descripcion', (p ->> 'CodigoEstado')::smallint, p ->> 'Estado',
    nullif(trim(p ->> 'Tipo'), ''),
    p -> 'Comprador' ->> 'CodigoOrganismo', trim(p -> 'Comprador' ->> 'NombreOrganismo'),
    trim(p -> 'Comprador' ->> 'NombreUnidad'),
    nullif(trim(p -> 'Comprador' ->> 'RegionUnidad'), ''), nullif(trim(p -> 'Comprador' ->> 'ComunaUnidad'), ''),
    nullif(p ->> 'MontoEstimado', '')::numeric, p ->> 'Moneda',
    public.mp_ts(p -> 'Fechas' ->> 'FechaPublicacion'),
    public.mp_ts(p -> 'Fechas' ->> 'FechaCierre'),
    public.mp_ts(p -> 'Fechas' ->> 'FechaAdjudicacion'),
    p, v_hash, now()
  )
  on conflict (codigo) do update set
    nombre = excluded.nombre, descripcion = excluded.descripcion, estado = excluded.estado,
    estado_nombre = excluded.estado_nombre, tipo = excluded.tipo,
    organismo_codigo = excluded.organismo_codigo, organismo_nombre = excluded.organismo_nombre,
    unidad_nombre = excluded.unidad_nombre, region = excluded.region, comuna = excluded.comuna,
    monto_estimado = excluded.monto_estimado, moneda = excluded.moneda,
    fecha_publicacion = excluded.fecha_publicacion, fecha_cierre = excluded.fecha_cierre,
    fecha_adjudicacion = excluded.fecha_adjudicacion, raw = excluded.raw,
    content_hash = excluded.content_hash, detail_fetched_at = excluded.detail_fetched_at;

  delete from public.tender_items where tender_codigo = v_codigo;
  insert into public.tender_items (tender_codigo, correlativo, unspsc, categoria_codigo, categoria,
                                   nombre_producto, descripcion, cantidad, unidad)
  select v_codigo, (i ->> 'Correlativo')::int, i ->> 'CodigoProducto', i ->> 'CodigoCategoria',
         i ->> 'Categoria', i ->> 'NombreProducto', i ->> 'Descripcion',
         nullif(i ->> 'Cantidad', '')::numeric, i ->> 'UnidadMedida'
  from jsonb_array_elements(coalesce(p -> 'Items' -> 'Listado', '[]'::jsonb)) i
  on conflict do nothing;

  -- Solo se enriquecen con IA las publicadas cuyo contenido cambió
  if (p ->> 'CodigoEstado')::int = 5 and v_hash is distinct from v_old_hash then
    perform pgmq.send('tender_enrich', jsonb_build_object('codigo', v_codigo));
    v_enqueued := true;
  end if;

  return jsonb_build_object('codigo', v_codigo, 'enrich_enqueued', v_enqueued);
end $$;

-- ---------------------------------------------------------------------------
-- Matching: puntaje de un perfil contra una licitación
--   score = 0.45 · cobertura de palabras clave + 0.55 · similitud semántica normalizada
--   (si el perfil no tiene embedding aún, solo cuentan las palabras clave)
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
begin
  select * into t from public.tenders where codigo = p_codigo;
  if not found or t.estado is distinct from 5 or t.fecha_cierre <= now() then return; end if;

  -- Filtros duros
  if cardinality(p_profile.regions) > 0 and not (t.region = any (p_profile.regions)) then return; end if;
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

  if v_sem is null then
    v_score := v_kw_score;
  elsif v_kw_total = 0 then
    v_score := v_sem;
  else
    v_score := 0.45 * v_kw_score + 0.55 * v_sem;
  end if;

  return query select v_score, jsonb_build_object(
    'keyword_hits', to_jsonb(v_kw_hits), 'keyword_score', round(v_kw_score::numeric, 3),
    'similarity', round(v_sim::numeric, 3), 'semantic_score', round(v_sem::numeric, 3));
end $$;

-- Inserta un match respetando la cuota mensual del plan y lo encola para notificar
create or replace function public.upsert_match(p_profile public.watch_profiles, p_codigo text, p_notify boolean)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  r record;
  v_limit int;
  v_period text := to_char(now() at time zone 'America/Santiago', 'YYYY-MM');
  v_used int;
  v_id uuid;
begin
  select * into r from public.compute_match(p_profile, p_codigo);
  if r.score is null or r.score < p_profile.min_score then return false; end if;
  if exists (select 1 from public.matches m where m.profile_id = p_profile.id and m.tender_codigo = p_codigo) then
    return false;
  end if;

  v_limit := public.org_limit(p_profile.org_id, 'matches_per_month');
  select coalesce(value, 0) into v_used from public.usage_counters
   where org_id = p_profile.org_id and metric = 'matches' and period = v_period;
  if v_limit >= 0 and coalesce(v_used, 0) >= v_limit then return false; end if;

  insert into public.matches (profile_id, org_id, tender_codigo, score, score_detail)
  values (p_profile.id, p_profile.org_id, p_codigo, r.score, r.detail)
  returning id into v_id;

  insert into public.usage_counters (org_id, metric, period, value)
  values (p_profile.org_id, 'matches', v_period, 1)
  on conflict (org_id, metric, period) do update set value = public.usage_counters.value + 1;

  if p_notify then
    perform pgmq.send('alert_dispatch', jsonb_build_object('match_id', v_id));
  end if;
  return true;
end $$;

-- Nueva licitación enriquecida → evaluar contra todos los perfiles activos
create or replace function public.match_tender(p_codigo text)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  wp public.watch_profiles;
  n int := 0;
begin
  for wp in select * from public.watch_profiles where active loop
    if public.upsert_match(wp, p_codigo, true) then n := n + 1; end if;
  end loop;
  return n;
end $$;

-- Perfil nuevo/editado → evaluar contra licitaciones abiertas (sin notificar en masa)
-- Ejecutable por miembros de la organización dueña del perfil.
create or replace function public.match_profile(p_profile_id uuid)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  wp public.watch_profiles;
  v_codigo text;
  n int := 0;
begin
  select * into wp from public.watch_profiles where id = p_profile_id;
  if not found then return 0; end if;
  if auth.role() <> 'service_role' and not public.is_org_member(wp.org_id) then
    raise exception 'forbidden';
  end if;

  for v_codigo in
    select t.codigo from public.tenders t
    where t.estado = 5 and t.fecha_cierre > now() and t.detail_fetched_at is not null
    order by t.fecha_publicacion desc nulls last
    limit 3000
  loop
    if public.upsert_match(wp, v_codigo, false) then n := n + 1; end if;
  end loop;
  return n;
end $$;

-- Guardar resultado de Gemini y disparar matching
create or replace function public.save_tender_ai(
  p_codigo text, p_model text, p_prompt_version text, p_summary jsonb, p_embedding text)
returns integer language plpgsql security definer set search_path = '' as $$
begin
  insert into public.tender_ai (tender_codigo, model, prompt_version, summary, rubro, keywords,
                                apta_pyme, complejidad, embedding)
  values (p_codigo, p_model, p_prompt_version, p_summary,
          p_summary ->> 'rubro',
          coalesce(array(select jsonb_array_elements_text(p_summary -> 'palabras_clave')), '{}'),
          (p_summary ->> 'apta_pyme')::boolean,
          p_summary ->> 'complejidad',
          p_embedding::extensions.vector)
  on conflict (tender_codigo) do update set
    model = excluded.model, prompt_version = excluded.prompt_version, summary = excluded.summary,
    rubro = excluded.rubro, keywords = excluded.keywords, apta_pyme = excluded.apta_pyme,
    complejidad = excluded.complejidad, embedding = excluded.embedding, created_at = now();
  return public.match_tender(p_codigo);
end $$;

-- ---------------------------------------------------------------------------
-- Permisos: estas funciones solo las usa el backend (service_role)
-- ---------------------------------------------------------------------------
do $$
declare f text;
begin
  foreach f in array array[
    'queue_read(text,integer,integer)', 'queue_delete(text,bigint[])', 'queue_metrics()',
    'bump_api_usage(text,integer)', 'ingest_listing(jsonb)', 'ingest_detail(jsonb)',
    'compute_match(public.watch_profiles,text)', 'upsert_match(public.watch_profiles,text,boolean)',
    'match_tender(text)', 'save_tender_ai(text,text,text,jsonb,text)'
  ] loop
    execute format('revoke execute on function public.%s from public, anon, authenticated', f);
  end loop;
end $$;
revoke execute on function public.match_profile(uuid) from public, anon;
grant execute on function public.match_profile(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Cron: invoca las Edge Functions. URL y secreto viven en Vault
-- (se cargan con scripts/setup-vault.mjs, nunca en migraciones).
-- ---------------------------------------------------------------------------
create or replace function public.invoke_function(p_name text, p_body jsonb default '{}'::jsonb)
returns bigint language sql security definer set search_path = '' as $$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url') || '/functions/v1/' || p_name,
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret')),
    body := p_body,
    timeout_milliseconds := 150000
  );
$$;
revoke execute on function public.invoke_function(text, jsonb) from public, anon, authenticated;

select cron.schedule('mp-ingest-list',  '*/10 * * * *', $$ select public.invoke_function('ingest-list') $$);
select cron.schedule('mp-fetch-detail', '* * * * *',    $$ select public.invoke_function('fetch-detail') $$);
select cron.schedule('ai-enrich',       '* * * * *',    $$ select public.invoke_function('enrich') $$);
select cron.schedule('cleanup-net',     '17 3 * * *',   $$ delete from net._http_response where created < now() - interval '2 days' $$);
