-- Conserva solo los últimos N meses del histórico (plan gratuito: 500 MB)
create or replace function public.prune_history(p_keep_months integer default 6)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_cutoff text := to_char((current_date - make_interval(months => p_keep_months)), 'YYYY-MM'); v_del int;
begin
  delete from public.hist_tenders where periodo < v_cutoff;   -- hist_bids se borra en cascada
  get diagnostics v_del = row_count;
  delete from public.bidders d where not exists (select 1 from public.hist_bids b where b.rut = d.rut);
  perform public.refresh_market_views();
  return jsonb_build_object('corte', v_cutoff, 'licitaciones_eliminadas', v_del);
end $$;
revoke execute on function public.prune_history(integer) from public, anon, authenticated;
