// Cada 10 min: trae el listado de licitaciones activas + las del día y
// encola el detalle de las nuevas o con cambio de estado.
import { cronJob } from '../_shared/runtime.ts';
import { MercadoPublico, todayCL } from '../_shared/mercadopublico.ts';

cronJob('ingest-list', async (db) => {
  const mp = new MercadoPublico(db);
  const activas = await mp.list({ estado: 'activas' });
  const hoy = await mp.list({ fecha: todayCL() });

  const byCode = new Map(activas.map((i) => [i.CodigoExterno, i]));
  for (const i of hoy) byCode.set(i.CodigoExterno, i);
  const items = [...byCode.values()];

  let totals = { received: 0, new: 0, changed: 0 };
  for (let i = 0; i < items.length; i += 1000) {
    const { data, error } = await db.rpc('ingest_listing', { p_items: items.slice(i, i + 1000) });
    if (error) throw new Error(`ingest_listing: ${error.message}`);
    totals = { received: totals.received + data.received, new: totals.new + data.new, changed: totals.changed + data.changed };
  }
  return { activas: activas.length, hoy: hoy.length, ...totals };
});
