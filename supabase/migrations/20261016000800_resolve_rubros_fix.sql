-- Rubros desde texto: primero por nombre de la familia; solo si no hay, por productos oficiales;
-- y como último recurso por palabras sugeridas (más ruidosas).
create or replace function public.resolve_rubros(p_q text)
returns text[] language plpgsql stable security definer set search_path = '' as $$
declare
  -- solo letras y números: se usa como inicio de palabra en una expresión regular
  v text := '\m' || regexp_replace(public.norm_txt(p_q), '[^a-z0-9 ]', '', 'g');
  r text[];
begin
  if p_q ~ '^\s*\d{4}(\s*,\s*\d{4})*\s*$' then
    return regexp_split_to_array(regexp_replace(p_q, '\s', '', 'g'), ',');
  end if;
  select array_agg(codigo) into r from public.rubro_catalog where public.norm_txt(nombre) ~ v;
  if r is null then
    select array_agg(codigo) into r from public.rubro_catalog where public.norm_txt(array_to_string(productos, ' ')) ~ v;
  end if;
  if r is null then
    select array_agg(codigo) into r from (
      select codigo from public.rubro_catalog where public.norm_txt(array_to_string(sugeridas, ' ')) ~ v
      order by licitaciones desc limit 3) x;
  end if;
  return coalesce(r, '{}');
end $$;
revoke execute on function public.resolve_rubros(text) from public, anon;
grant execute on function public.resolve_rubros(text) to authenticated, service_role;
