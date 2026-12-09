-- ============================================================================
-- MPWatcher · Fase E: claves API y servidor MCP (plan Equipo)
-- El servidor MCP usa la clave de servicio; por eso las herramientas se exponen
-- mediante `api_call`, que solo permite una lista cerrada de herramientas de lectura
-- y fija la organización de la clave API.
-- ============================================================================
create table if not exists public.api_keys (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references public.organizations (id) on delete cascade,
  name          text not null check (length(name) between 2 and 60),
  prefix        text not null,                 -- primeros caracteres, para reconocerla
  hash          text not null unique,          -- sha256 del token (el token no se guarda)
  created_by    uuid references auth.users (id) on delete set null,
  last_used_at  timestamptz,
  revoked_at    timestamptz,
  created_at    timestamptz not null default now()
);
alter table public.api_keys enable row level security;
create policy api_keys_member_select on public.api_keys for select to authenticated using (public.is_org_member(org_id));

-- La organización "actual" puede venir del contexto de la API, pero SOLO cuando no hay
-- un usuario autenticado (una sesión normal siempre usa su propia organización).
create or replace function public.my_org_id()
returns uuid language sql stable security definer set search_path = '' as $$
  select case
    when auth.uid() is null then nullif(current_setting('mpw.api_org_id', true), '')::uuid
    else (select m.org_id from public.memberships m where m.user_id = auth.uid() order by m.created_at limit 1)
  end;
$$;

-- Crear y revocar claves (solo administradores de organizaciones con api_access)
create or replace function public.create_api_key(p_name text, p_hash text, p_prefix text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_org uuid := public.my_org_id(); v_id uuid;
begin
  if v_org is null or not public.is_org_admin(v_org) then raise exception 'forbidden'; end if;
  if not public.has_feature(v_org, 'api_access') then raise exception 'PLAN_LIMIT:api_access'; end if;
  if (select count(*) from public.api_keys where org_id = v_org and revoked_at is null) >= 5 then
    raise exception 'PLAN_LIMIT:api_keys' using hint = 'Máximo 5 claves activas.';
  end if;
  insert into public.api_keys (org_id, name, prefix, hash, created_by)
  values (v_org, p_name, p_prefix, p_hash, auth.uid()) returning id into v_id;
  return v_id;
end $$;

create or replace function public.revoke_api_key(p_id uuid)
returns void language sql security definer set search_path = '' as $$
  update public.api_keys set revoked_at = now()
  where id = p_id and public.is_org_admin(org_id) and revoked_at is null;
$$;

-- Autenticación de una clave (servidor MCP)
create or replace function public.api_key_auth(p_hash text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare k public.api_keys;
begin
  select * into k from public.api_keys where hash = p_hash and revoked_at is null;
  if not found then return jsonb_build_object('ok', false, 'error', 'Clave API inválida o revocada.'); end if;
  if not public.has_feature(k.org_id, 'api_access') then
    return jsonb_build_object('ok', false, 'error', 'El plan de la organización no incluye acceso a la API.');
  end if;
  update public.api_keys set last_used_at = now() where id = k.id;
  return jsonb_build_object('ok', true, 'key_id', k.id, 'org_id', k.org_id);
end $$;

-- Despacho de herramientas de solo lectura para la API
create or replace function public.api_call(p_org uuid, p_tool text, p_args jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare a jsonb := coalesce(p_args, '{}'::jsonb); r jsonb;
begin
  perform set_config('mpw.api_org_id', p_org::text, true);
  case p_tool
    when 'buscar_licitaciones' then
      r := public.tool_search_tenders(a ->> 'texto', a ->> 'region', a ->> 'tipo', (a ->> 'monto_min')::numeric, (a ->> 'monto_max')::numeric,
                                      coalesce((a ->> 'solo_abiertas')::boolean, true), (a ->> 'cierra_en_dias')::int, a ->> 'organismo',
                                      coalesce((a ->> 'limite')::int, 10));
    when 'ver_licitacion' then
      -- se quita la relación calculada sin RLS y se agrega la de la organización de la clave
      r := public.tool_tender_detail(a ->> 'codigo') - 'mi_relacion';
      r := r || jsonb_build_object('mi_relacion', (
        select jsonb_build_object('puntaje', max(m.score), 'estado', (array_agg(m.status::text order by m.score desc))[1])
        from public.matches m where m.org_id = p_org and m.tender_codigo = upper(trim(a ->> 'codigo'))));
    when 'mis_oportunidades' then
      r := (select coalesce(jsonb_agg(jsonb_build_object('codigo', f.codigo, 'coincidencia_pct', round(least(1, f.score) * 100),
              'perfiles', f.profiles, 'licitacion', f.tender)), '[]'::jsonb)
            from public.panel_feed(null, array['new', 'seen'], coalesce(a ->> 'orden', 'score'), least(coalesce((a ->> 'limite')::int, 10), 25)) f);
    when 'licitaciones_en_seguimiento' then
      r := (select coalesce(jsonb_agg(x), '[]'::jsonb) from (
              select distinct on (t.codigo) t.codigo, t.nombre, t.organismo_nombre, t.estado_nombre, t.fecha_cierre
              from public.matches m join public.tenders t on t.codigo = m.tender_codigo
              where m.org_id = p_org and m.status in ('saved', 'preparing', 'submitted') order by t.codigo) x);
    when 'estadisticas_mercado' then r := public.tool_market_stats(a ->> 'texto', a ->> 'region', coalesce((a ->> 'dias')::int, 90));
    when 'competidores' then r := public.tool_competitors(a ->> 'rubro', a ->> 'region', coalesce((a ->> 'limite')::int, 10));
    when 'compradores_clave' then r := public.tool_key_buyers(a ->> 'rubro', a ->> 'region', coalesce((a ->> 'limite')::int, 10));
    when 'adjudicaciones_similares' then r := public.tool_similar_awarded(a ->> 'texto', a ->> 'region', 10);
    when 'mis_ofertas_historicas' then r := public.tool_my_bids(coalesce((a ->> 'meses')::int, 6));
    when 'analizar_ofertas_licitacion' then r := public.tool_tender_bids(a ->> 'codigo');
    else r := jsonb_build_object('error', 'Herramienta no disponible: ' || p_tool);
  end case;
  return r;
end $$;

revoke execute on function public.api_key_auth(text) from public, anon, authenticated;
revoke execute on function public.api_call(uuid, text, jsonb) from public, anon, authenticated;
revoke execute on function public.create_api_key(text, text, text) from public, anon;
revoke execute on function public.revoke_api_key(uuid) from public, anon;
grant execute on function public.create_api_key(text, text, text), public.revoke_api_key(uuid) to authenticated;
