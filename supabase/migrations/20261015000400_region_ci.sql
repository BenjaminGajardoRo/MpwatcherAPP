-- Mercado Público no es consistente con mayúsculas en nombres de región
-- ("Región de los Lagos" vs "Región de Los Ríos"): comparar sin distinguir.
create or replace function public.norm_region(p text)
returns text language sql immutable as $$ select lower(trim(p)) $$;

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
  if cardinality(p_profile.regions) > 0 and not (public.norm_region(t.region) = any (select public.norm_region(r) from unnest(p_profile.regions) r)) then return; end if;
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

revoke execute on function public.compute_match(public.watch_profiles, text) from public, anon, authenticated;
