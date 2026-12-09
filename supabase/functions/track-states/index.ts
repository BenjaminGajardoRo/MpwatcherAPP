// Cada 2 horas: revisa qué licitaciones cambiaron de estado hoy y ayer (cerrada, desierta,
// adjudicada, revocada, suspendida) y encola el detalle solo de las ya registradas.
// Unas 10 llamadas a la API por ejecución, en vez de consultar licitación por licitación.
import { cronJob } from '../_shared/runtime.ts';
import { MercadoPublico } from '../_shared/mercadopublico.ts';

const ESTADOS = ['cerrada', 'desierta', 'adjudicada', 'revocada', 'suspendida'];

const ddmmyyyy = (d: Date) => {
  const p = new Intl.DateTimeFormat('es-CL', { timeZone: 'America/Santiago', day: '2-digit', month: '2-digit', year: 'numeric' }).formatToParts(d);
  const g = (t: string) => p.find((x) => x.type === t)!.value;
  return `${g('day')}${g('month')}${g('year')}`;
};

cronJob('track-states', async (db) => {
  const mp = new MercadoPublico(db);
  const dias = [ddmmyyyy(new Date()), ddmmyyyy(new Date(Date.now() - 86_400_000))];
  const stats: Record<string, { recibidas: number; cambiaron: number }> = {};
  for (const estado of ESTADOS) {
    let recibidas = 0, cambiaron = 0;
    for (const fecha of dias) {
      const items = await mp.list({ estado, fecha });
      if (!items.length) continue;
      const { data, error } = await db.rpc('ingest_state_list', { p_items: items });
      if (error) throw new Error(`ingest_state_list: ${error.message}`);
      recibidas += data.received;
      cambiaron += data.changed;
    }
    stats[estado] = { recibidas, cambiaron };
  }
  return stats;
});
