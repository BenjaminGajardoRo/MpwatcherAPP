-- Datos del radar semanal para una organización (solo service_role)
create or replace function public.radar_data(p_org uuid, p_rubros text[])
returns jsonb language sql stable security definer set search_path = '' as $$
  with org as (select rut from public.organizations where id = p_org),
  comp as (
    select m.rut, sum(m.ganadas) ganadas, sum(m.monto_ganado) monto
    from public.mv_competition m where m.rubro = any (p_rubros)
      and m.ultima >= current_date - 60 and m.rut is distinct from (select rut from org)
    group by 1 order by 2 desc, 3 desc nulls last limit 5
  ),
  buyers as (
    select organismo, count(*) n, sum(monto_adjudicado) monto
    from public.hist_tenders where rubro = any (p_rubros) and fecha_adjudicacion >= current_date - 90
    group by 1 order by 2 desc limit 5
  )
  select jsonb_build_object(
    'rubros', (select jsonb_agg(nombre) from public.rubro_catalog where codigo = any (p_rubros)),
    'abiertas', (select count(distinct t.codigo) from public.tenders t join public.tender_items i on i.tender_codigo = t.codigo
                 where t.estado = 5 and t.fecha_cierre > now() and left(i.categoria_codigo, 4) = any (p_rubros)),
    'competidores', (select jsonb_agg(jsonb_build_object('nombre', public.bidder_label(c.rut, d.nombre), 'ganadas', c.ganadas, 'monto', c.monto))
                     from comp c left join public.bidders d on d.rut = c.rut),
    'compradores', (select jsonb_agg(jsonb_build_object('organismo', organismo, 'licitaciones', n, 'monto', monto)) from buyers)
  );
$$;
revoke execute on function public.radar_data(uuid, text[]) from public, anon, authenticated;
