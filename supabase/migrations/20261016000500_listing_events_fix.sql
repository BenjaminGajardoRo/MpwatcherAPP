-- ============================================================================
-- El listado ya no cambia el estado de licitaciones existentes: solo encola su
-- detalle. Así `ingest_detail` ve el estado anterior y registra el evento que
-- dispara al agente Vigía.
-- ============================================================================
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
  inserted as (
    -- solo licitaciones nuevas; las existentes se actualizan vía detalle
    insert into public.tenders (codigo, nombre, estado, fecha_cierre)
    select codigo, nombre, estado, fecha_cierre from prev where existing is null
    on conflict (codigo) do nothing
    returning codigo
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
revoke execute on function public.ingest_listing(jsonb) from public, anon, authenticated;
