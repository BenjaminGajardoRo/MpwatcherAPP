-- Mejor orden en la búsqueda de proveedores: prefijo > palabra completa > similitud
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
    order by (s.nombre_busqueda like v_q || '%') desc,                 -- empieza con lo buscado
             (s.nombre_busqueda ~ ('\m' || v_q || '\M')) desc,            -- contiene la palabra completa
             extensions.word_similarity(v_q, s.nombre_busqueda) desc,
             s.ocs desc
    limit p_limit;
end $$;
