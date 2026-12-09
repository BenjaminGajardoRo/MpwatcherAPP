// Utilidades comunes de las Edge Functions de MPWatcher.
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2.58.0';

export const env = (key: string, fallback?: string): string => {
  const v = Deno.env.get(key) ?? fallback;
  if (v === undefined) throw new Error(`Falta la variable de entorno ${key}`);
  return v;
};

export const admin = (): SupabaseClient =>
  createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), {
    auth: { persistSession: false, autoRefreshToken: false },
  });

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

/**
 * Envuelve un job invocado por pg_cron: valida el secreto, registra la
 * ejecución en `ingest_runs` y devuelve las estadísticas.
 */
export function cronJob(name: string, run: (db: SupabaseClient, input: Record<string, unknown>) => Promise<Record<string, unknown>>) {
  Deno.serve(async (req) => {
    if (req.headers.get('x-cron-secret') !== env('CRON_SECRET')) return json({ error: 'unauthorized' }, 401);
    const input = await req.json().catch(() => ({}));
    const db = admin();
    const { data: runRow } = await db.from('ingest_runs').insert({ job: name }).select('id').single();
    try {
      const stats = await run(db, input);
      await db.from('ingest_runs').update({ finished_at: new Date().toISOString(), ok: true, stats }).eq('id', runRow?.id);
      return json({ ok: true, ...stats });
    } catch (e) {
      const error = e instanceof Error ? e.message : String(e);
      console.error(`[${name}]`, error);
      await db.from('ingest_runs').update({ finished_at: new Date().toISOString(), ok: false, error }).eq('id', runRow?.id);
      return json({ ok: false, error }, 500);
    }
  });
}

export type QueueMsg<T> = { msg_id: number; read_ct: number; message: T };

export async function readQueue<T>(db: SupabaseClient, queue: string, vt: number, qty: number) {
  const { data, error } = await db.rpc('queue_read', { p_queue: queue, p_vt: vt, p_qty: qty });
  if (error) throw new Error(`queue_read ${queue}: ${error.message}`);
  return (data ?? []) as QueueMsg<T>[];
}

export async function ackQueue(db: SupabaseClient, queue: string, ids: number[]) {
  if (!ids.length) return;
  const { error } = await db.rpc('queue_delete', { p_queue: queue, p_msg_ids: ids });
  if (error) throw new Error(`queue_delete ${queue}: ${error.message}`);
}
