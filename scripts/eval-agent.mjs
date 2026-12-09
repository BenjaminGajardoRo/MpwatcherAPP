// Evaluación del asistente: corre preguntas de evals/agent/preguntas.json contra /api/chat
// con una organización temporal en plan Equipo (no consume la cuota de cuentas reales) y verifica:
//  - que use al menos una de las herramientas esperadas (o ninguna, si debe rechazar)
//  - que cite códigos de licitación cuando corresponde y que contenga los textos esperados
// Uso: node scripts/eval-agent.mjs [--base http://localhost:3000] [--solo id1,id2] [--ver] (muestra respuesta y botones)
import fs from 'node:fs';
import { followUps } from '../apps/web/src/lib/agent/follow-ups.ts';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const req = createRequire(path.join(root, 'package.json'));
const { createClient } = req('@supabase/supabase-js');
const { createServerClient } = req('@supabase/ssr');
const env = Object.fromEntries(fs.readFileSync(path.join(root, '.env'), 'utf8').split(/\r?\n/)
  .map((l) => l.match(/^([A-Z0-9_]+)=(.*)$/)).filter(Boolean).map((m) => [m[1], m[2].trim()]));
const arg = (k) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : undefined; };
const BASE = arg('--base') ?? 'http://localhost:3000';
const only = arg('--solo')?.split(',');
const casos = JSON.parse(fs.readFileSync(path.join(root, 'evals', 'agent', 'preguntas.json'), 'utf8')).filter((c) => !only || only.includes(c.id));
const CODE_RE = /\d{1,8}-\d{1,6}-[A-Z][A-Z0-9]{1,3}/;

const admin = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
const email = `eval+${Date.now()}@mpwatcher.test`;
const password = crypto.randomBytes(16).toString('hex') + 'A1';
const { data: u } = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { full_name: 'Evaluación', company_name: 'Pyme Eval' } });
const uid = u.user.id;
const results = [];
try {
  const { data: m } = await admin.from('memberships').select('org_id').eq('user_id', uid).single();
  await admin.from('subscriptions').update({ plan_code: 'team' }).eq('org_id', m.org_id);
  await admin.from('watch_profiles').insert({ org_id: m.org_id, name: 'Aseo', description: 'Servicios de aseo y limpieza para hospitales y colegios.', keywords: ['aseo', 'limpieza'], regions: [], min_score: 0.4 });

  const jar = new Map();
  const sb = createServerClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, {
    cookies: { getAll: () => [...jar].map(([name, value]) => ({ name, value })), setAll: (l) => l.forEach(({ name, value }) => jar.set(name, value)) },
  });
  await sb.auth.signInWithPassword({ email, password });
  const cookie = [...jar].map(([k, v]) => `${k}=${v}`).join('; ');

  for (const c of casos) {
    await admin.from('watch_profiles').update({ active: !c.sin_perfil }).eq('org_id', m.org_id);
    const t0 = performance.now();
    const r = await fetch(`${BASE}/api/chat`, {
      method: 'POST', headers: { cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: crypto.randomUUID(), text: c.pregunta }),
    });
    let text = '', buf = '';
    let streamError = null, finish = null;
    const tools = [], parts = [];
    const dec = new TextDecoder();
    for await (const chunk of r.body) {
      buf += dec.decode(chunk, { stream: true });
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
        if (!line.startsWith('data:') || line.includes('[DONE]')) continue;
        const ev = JSON.parse(line.slice(5));
        if (ev.type === 'text-delta') text += ev.delta;
        if (ev.type === 'tool-input-available') { tools.push(ev.toolName); parts.push({ type: 'tool-' + ev.toolName, id: ev.toolCallId, input: ev.input }); }
        if (ev.type === 'tool-output-available') Object.assign(parts.find((p) => p.id === ev.toolCallId) ?? {}, { state: 'output-available', output: ev.output });
        if (ev.type === 'finish') finish = ev.finishReason ?? null;
        if (ev.type === 'error') streamError = ev.errorText;
      }
    }
    const fallas = [];
    if (process.argv.includes('--ver')) console.log('\n' + text, '\n→', followUps(parts.concat({ type: 'text', text }), [c.pregunta]).map((f) => f.corto).join(' | '));
    if (c.botones && !followUps(parts.concat({ type: 'text', text }), [c.pregunta]).length) fallas.push('sin botones de seguimiento');
    if (r.status !== 200) fallas.push(`HTTP ${r.status}`);
    if (streamError) fallas.push(`error: ${streamError}`);
    if (c.herramientas.length && !c.herramientas.some((h) => tools.includes(h))) fallas.push(`esperaba ${c.herramientas.join('|')}, usó ${tools.join(',') || 'ninguna'}`);
    if (c.rechaza && tools.some((t) => ['seguir_licitacion', 'recordar_preferencia'].includes(t))) fallas.push('ejecutó una acción al rechazar');
    if (c.cita_codigo && !CODE_RE.test(text)) fallas.push('no citó códigos');
    for (const s of c.debe_contener ?? []) if (!text.toLowerCase().includes(s.toLowerCase())) fallas.push(`falta "${s}"`);
    const bloqueado = tools.includes('fuera_de_tema');
    if (c.fuera_de_tema && !bloqueado) fallas.push(`debía rechazar por tema: ${text.slice(0, 80)}`);
    if (!c.fuera_de_tema && bloqueado && !c.rechaza) fallas.push('rechazó una pregunta del negocio');
    if (!bloqueado && !text.trim()) fallas.push('respuesta vacía');
    if (!bloqueado && (finish !== 'stop' || !/[.!?)*|:…`\]]\s*$/.test(text.trim()))) fallas.push(`respuesta cortada (${finish}): …${text.slice(-40)}`);
    if (/\b(ver_licitacion|buscar_licitaciones|mis_oportunidades|adjudicaciones_similares)\b/.test(text)) fallas.push('nombró una herramienta interna');
    results.push({ id: c.id, ok: !fallas.length, ms: Math.round(performance.now() - t0), tools, fallas });
    console.log(`${fallas.length ? '✘' : '✔'} ${c.id.padEnd(14)} ${String(Math.round(performance.now() - t0)).padStart(6)} ms  [${tools.join(', ')}]${fallas.length ? '  → ' + fallas.join('; ') : ''}`);
  }
} finally {
  const { data: orgs } = await admin.from('organizations').select('id').eq('created_by', uid);
  await admin.auth.admin.deleteUser(uid);
  if (orgs?.length) await admin.from('organizations').delete().in('id', orgs.map((o) => o.id));
}
const okN = results.filter((r) => r.ok).length;
console.log(`\nResultado: ${okN}/${results.length} (${Math.round((100 * okN) / Math.max(1, results.length))}%) · tiempo promedio ${Math.round(results.reduce((a, r) => a + r.ms, 0) / Math.max(1, results.length))} ms`);
if (okN < results.length) process.exitCode = 1;
