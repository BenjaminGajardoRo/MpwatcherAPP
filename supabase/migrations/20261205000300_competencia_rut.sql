-- Algunos RUT llegan con "k" minúscula y puntos: se guarda una versión normalizada para comparar
drop index if exists public.tender_awards_rut_norm_idx;
alter table public.tender_awards add column if not exists rut_norm text generated always as (upper(replace(rut_proveedor, '.', ''))) stored;
create index if not exists tender_awards_rut_norm_idx on public.tender_awards (rut_norm);
CREATE OR REPLACE FUNCTION public.competitor_detail(p_rut text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_org uuid := public.my_org_id();
  v_me text := public.my_org_rut();
  v_rut text := upper(replace(trim(coalesce(p_rut, '')), '.', ''));
begin
  if not public.has_feature(v_org, 'competitor_tracking') then return jsonb_build_object('error', 'Disponible en el plan Pro.'); end if;
  if not public.is_company_rut(v_rut) then return jsonb_build_object('error', 'RUT de empresa no válido (las personas naturales no se muestran).'); end if;
  return (
    with b as (select x.*, t.nombre, t.organismo, t.region, t.rubro, t.fecha_adjudicacion, t.numero_oferentes
               from public.hist_bids x join public.hist_tenders t on t.codigo = x.tender_codigo where x.rut = v_rut),
    vivo as (select a.tender_codigo, t.nombre, t.organismo_nombre, t.region, sum(a.monto_total) monto, max(a.seen_at) visto
             from public.tender_awards a join public.tenders t on t.codigo = a.tender_codigo
             where a.rut_norm = v_rut group by 1, 2, 3, 4)
    select jsonb_build_object(
      'rut', v_rut,
      'nombre', coalesce((select nombre from public.bidders where rut = v_rut), (select nombre from public.suppliers where replace(rut, '.', '') = v_rut limit 1), v_rut),
      'rastreado', exists (select 1 from public.tracked_competitors k where k.org_id = v_org and k.rut = v_rut),
      'resumen', (select jsonb_build_object('ofertas', count(*), 'ganadas', count(*) filter (where gano),
                   'tasa_pct', round(100.0 * count(*) filter (where gano) / nullif(count(*), 0), 1),
                   'monto_ganado', sum(monto_adjudicado) filter (where gano)) from b),
      'rubros', coalesce((select jsonb_agg(r) from (select b.rubro codigo, coalesce(c.nombre, b.rubro) nombre, count(*) ofertas, count(*) filter (where gano) ganadas
                 from b left join public.rubro_catalog c on c.codigo = b.rubro group by 1, 2 order by 4 desc, 3 desc limit 6) r), '[]'),
      'compradores', coalesce((select jsonb_agg(r) from (select organismo, count(*) filter (where gano) ganadas, sum(monto_adjudicado) filter (where gano) monto
                 from b group by 1 having count(*) filter (where gano) > 0 order by 2 desc, 3 desc nulls last limit 6) r), '[]'),
      'ultimas', coalesce((select jsonb_agg(r) from (select tender_codigo codigo, nombre, organismo, fecha_adjudicacion, gano, monto_ofertado, monto_adjudicado, numero_oferentes
                 from b order by fecha_adjudicacion desc nulls last limit 12) r), '[]'),
      'adjudicaciones_recientes', coalesce((select jsonb_agg(r) from (select tender_codigo codigo, nombre, organismo_nombre organismo, region, monto, visto
                 from vivo order by visto desc limit 10) r), '[]'),
      'cara_a_cara', case when v_me is null then null else (
         select jsonb_build_object('licitaciones', count(*), 'ganaste', count(*) filter (where m.gano), 'gano_el', count(*) filter (where x.gano))
         from public.hist_bids m join public.hist_bids x on x.tender_codigo = m.tender_codigo and x.rut = v_rut where m.rut = v_me) end,
      'cobertura', (select jsonb_build_object('desde', min(periodo), 'hasta', max(periodo)) from public.hist_tenders))
  );
end $function$
;

CREATE OR REPLACE FUNCTION public.my_tracked_competitors()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select coalesce(jsonb_agg(x order by x.adjudicaciones_30d desc, x.nombre), '[]'::jsonb) from (
    select k.rut, coalesce(d.nombre, k.nombre, k.rut) nombre, k.created_at,
      (select count(distinct a.tender_codigo) from public.tender_awards a where a.rut_norm = k.rut and a.seen_at > now() - interval '30 days') adjudicaciones_30d,
      (select sum(a.monto_total) from public.tender_awards a where a.rut_norm = k.rut and a.seen_at > now() - interval '30 days') monto_30d,
      (select count(*) filter (where b.gano) from public.hist_bids b where b.rut = k.rut) ganadas_historico
    from public.tracked_competitors k left join public.bidders d on d.rut = k.rut
    where k.org_id = public.my_org_id() and public.has_feature(k.org_id, 'competitor_tracking')) x
$function$
;

CREATE OR REPLACE FUNCTION public.notify_competitor_awards()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare n int;
begin
  insert into public.insights (org_id, kind, title, body, severity, tender_codigo, refs)
  select k.org_id, 'competencia',
         left(coalesce(d.nombre, k.nombre, k.rut) || ' ganó una licitación', 200),
         left(t.nombre || ' · ' || coalesce(t.organismo_nombre, '') ||
              coalesce(' · $' || to_char(sum(a.monto_total), 'FM999G999G999G999'), ''), 500),
         'info', a.tender_codigo, jsonb_build_object('rut', k.rut)
  from public.tracked_competitors k
  join public.tender_awards a on a.rut_norm = k.rut and a.seen_at > k.created_at and a.seen_at > now() - interval '2 days'
  join public.tenders t on t.codigo = a.tender_codigo
  left join public.bidders d on d.rut = k.rut
  where public.has_feature(k.org_id, 'competitor_tracking')
    and not exists (select 1 from public.insights i where i.org_id = k.org_id and i.kind = 'competencia'
                    and i.tender_codigo = a.tender_codigo and i.refs ->> 'rut' = k.rut)
  group by k.org_id, k.rut, k.nombre, d.nombre, a.tender_codigo, t.nombre, t.organismo_nombre;
  get diagnostics n = row_count;
  return n;
end $function$
;