// Cada minuto: consume la cola `tender_detail` y guarda el detalle completo.
// Corre en serie (la API rechaza peticiones simultáneas) y con tope de tiempo
// para no solaparse con la siguiente ejecución.
import { ackQueue, cronJob, readQueue, sleep } from '../_shared/runtime.ts';
import { BudgetExceeded, MercadoPublico } from '../_shared/mercadopublico.ts';

const MAX_RUNTIME_MS = 50_000;
const BATCH = 60;

cronJob('fetch-detail', async (db) => {
  const started = Date.now();
  const mp = new MercadoPublico(db);
  const msgs = await readQueue<{ codigo: string }>(db, 'tender_detail', 180, BATCH);
  let ok = 0, missing = 0, failed = 0, enrich = 0;
  let stopped: string | undefined;

  for (const m of msgs) {
    if (Date.now() - started > MAX_RUNTIME_MS) { stopped = 'time'; break; }
    try {
      const detail = await mp.detail(m.message.codigo);
      if (detail) {
        const { data, error } = await db.rpc('ingest_detail', { p: detail });
        if (error) throw new Error(error.message);
        if (data?.enrich_enqueued) enrich++;
        ok++;
      } else {
        missing++;
      }
      await ackQueue(db, 'tender_detail', [m.msg_id]);
    } catch (e) {
      if (e instanceof BudgetExceeded) { stopped = 'budget'; break; }
      failed++;
      console.error('detail', m.message.codigo, e instanceof Error ? e.message : e);
      if (m.read_ct >= 5) await ackQueue(db, 'tender_detail', [m.msg_id]); // descarta mensajes envenenados
    }
    await sleep(250);
  }
  return { read: msgs.length, ok, missing, failed, enrich_enqueued: enrich, stopped };
});
