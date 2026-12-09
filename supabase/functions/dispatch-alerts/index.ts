// Cada minuto: envía avisos push.
//  - {insight_id}: novedades de los agentes (todos los planes)
//  - {match_id}:   oportunidad nueva en tiempo real (solo planes con realtime_alerts;
//                  el plan Gratis la recibe en el resumen diario)
import { ackQueue, cronJob, env, readQueue } from '../_shared/runtime.ts';
import { sendPush, type PushPayload, type PushTarget } from '../_shared/push.ts';

type Msg = { insight_id?: number; match_id?: string };
const SITE = env('NEXT_PUBLIC_SITE_URL', 'https://mpwatcher.com');

cronJob('dispatch-alerts', async (db) => {
  const msgs = await readQueue<Msg>(db, 'alert_dispatch', 120, 30);
  let sent = 0, skipped = 0, gone = 0;

  for (const m of msgs) {
    let orgId: string | null = null;
    let payload: PushPayload | null = null;
    let ref: { insight_id?: number; match_id?: string } = {};

    if (m.message.insight_id) {
      const { data: ins } = await db.from('insights').select('id, org_id, title, body, tender_codigo, refs').eq('id', m.message.insight_id).maybeSingle();
      if (ins) {
        orgId = ins.org_id;
        const path = ins.tender_codigo ? `/oportunidades/${ins.tender_codigo}` : (ins.refs?.url ?? '/novedades');
        payload = { title: ins.title, body: String(ins.body).split('\n')[0].slice(0, 180), url: SITE + path, tag: `insight-${ins.id}` };
        ref = { insight_id: ins.id };
      }
    } else if (m.message.match_id) {
      const { data: mt } = await db.from('matches').select('id, org_id, score, tenders(codigo, nombre, organismo_nombre)').eq('id', m.message.match_id).maybeSingle();
      if (mt) {
        const { data: realtime } = await db.rpc('has_feature', { p_org: mt.org_id, p_feature: 'realtime_alerts' });
        if (realtime) {
          // deno-lint-ignore no-explicit-any
          const t = mt.tenders as any;
          orgId = mt.org_id;
          payload = {
            title: `Nueva oportunidad (${Math.round(Math.min(1, mt.score) * 100)}%)`,
            body: `${t.nombre} · ${t.organismo_nombre}`.slice(0, 180),
            url: `${SITE}/oportunidades/${t.codigo}`,
            tag: `match-${mt.id}`,
          };
          ref = { match_id: mt.id };
        }
      }
    }

    if (orgId && payload) {
      const { data: targets } = await db.rpc('push_targets', { p_org: orgId });
      // Un registro por persona (evita repetir el aviso), pero se envía a todos sus dispositivos
      const byUser = new Map<string, PushTarget[]>();
      for (const t of (targets ?? []) as PushTarget[]) byUser.set(t.user_id, [...(byUser.get(t.user_id) ?? []), t]);
      for (const [userId, devices] of byUser) {
        const { error: dup } = await db.from('alerts_sent').insert({ ...ref, user_id: userId, channel: 'push' });
        if (dup) continue; // ya enviado a esta persona
        let okDevices = 0, failed = 0;
        for (const t of devices) {
          const r = await sendPush(t, payload);
          if (r === 'ok') { sent++; okDevices++; }
          if (r === 'gone') {
            gone++;
            await db.from('push_subscriptions').delete().eq('endpoint', t.endpoint);
          }
          if (r === 'error') failed++;
        }
        if (!okDevices && failed) await db.from('alerts_sent').update({ error: 'push_failed' }).match({ ...ref, user_id: userId, channel: 'push' });
      }
    } else {
      skipped++;
    }
    await ackQueue(db, 'alert_dispatch', [m.msg_id]);
  }
  return { read: msgs.length, sent, skipped, gone };
});
