-- ============================================================================
-- Embeddings desacoplados del resumen (tier gratuito de Gemini: ~1.000 embeddings/día).
-- El resumen y el matching por palabras clave no esperan al embedding; cuando este
-- llega, se recalcula el matching para sumar las coincidencias semánticas.
-- ============================================================================
select pgmq.create('tender_embed');

create or replace function public.set_tender_embedding(p_codigo text, p_embedding text)
returns integer language plpgsql security definer set search_path = '' as $$
begin
  update public.tender_ai set embedding = p_embedding::extensions.vector where tender_codigo = p_codigo;
  return public.match_tender(p_codigo);
end $$;
revoke execute on function public.set_tender_embedding(text, text) from public, anon, authenticated;
