-- ============================================================================
-- MPWatcher · Directorio de proveedores del Estado
-- Se construye desde los datos abiertos de ChileCompra (órdenes de compra
-- mensuales) con scripts/import-suppliers.mjs. Permite buscar por nombre o RUT.
-- ============================================================================
create table if not exists public.suppliers (
  rut               text primary key,           -- normalizado: 12345678-9
  nombre            text not null,              -- razón social
  nombre_busqueda   text not null,              -- minúsculas, sin tildes ni signos (para búsqueda)
  actividad         text,
  comuna            text,
  region            text,
  codigo_proveedor  text,
  ocs               integer not null default 0, -- órdenes de compra en el período
  monto_clp         numeric(18, 0) not null default 0,
  rubros            jsonb not null default '[]'::jsonb,   -- [{codigo, nombre, n}]
  productos         text[] not null default '{}',
  periodo           text,                        -- ej. '2026-09'
  updated_at        timestamptz not null default now()
);
create index if not exists suppliers_nombre_trgm_idx on public.suppliers using gin (nombre_busqueda extensions.gin_trgm_ops);
alter table public.suppliers enable row level security;  -- acceso solo vía RPC

-- Búsqueda por nombre (similitud + prefijo) o por RUT (exacto)
create or replace function public.search_suppliers(p_q text, p_limit integer default 8)
returns table (rut text, nombre text, actividad text, comuna text, region text, ocs integer)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_q text := lower(trim(p_q));
  v_digits text := regexp_replace(p_q, '[^0-9kK]', '', 'g');
begin
  if length(v_q) < 3 then return; end if;

  -- Parece RUT: buscar por coincidencia exacta del cuerpo
  if v_q ~ '^[0-9.\-\s]+[0-9kK]?$' and length(v_digits) >= 7 then
    return query
      select s.rut, s.nombre, s.actividad, s.comuna, s.region, s.ocs from public.suppliers s
      where s.rut = left(upper(v_digits), -1) || '-' || right(upper(v_digits), 1)
         or s.rut like left(v_digits, 8) || '%'
      order by s.ocs desc limit p_limit;
    return;
  end if;

  v_q := regexp_replace(translate(v_q, 'áéíóúüñ', 'aeiouun'), '[^a-z0-9 ]', ' ', 'g');
  v_q := regexp_replace(trim(v_q), '\s+', ' ', 'g');
  return query
    select s.rut, s.nombre, s.actividad, s.comuna, s.region, s.ocs from public.suppliers s
    where s.nombre_busqueda like '%' || v_q || '%'
       or s.nombre_busqueda operator(extensions.%) v_q
    order by (s.nombre_busqueda like v_q || '%') desc,
             extensions.similarity(s.nombre_busqueda, v_q) desc,
             s.ocs desc
    limit p_limit;
end $$;
revoke execute on function public.search_suppliers(text, integer) from public, anon;
grant execute on function public.search_suppliers(text, integer) to authenticated;
