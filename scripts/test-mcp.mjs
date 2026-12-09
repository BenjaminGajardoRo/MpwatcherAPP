// Prueba del servidor MCP con una organización temporal en plan Equipo. Limpia todo al terminar.
import fs from 'node:fs';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { createClient } = createRequire(path.join(root, 'package.json'))('@supabase/supabase-js');
const env = Object.fromEntries(fs.readFileSync(path.join(root, '.env'), 'utf8').split(/\r?\n/)
  .map((l) => l.match(/^([A-Z0-9_]+)=(.*)$/)).filter(Boolean).map((m) => [m[1], m[2].trim()]));
const admin = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
const URL_ = `${env.NEXT_PUBLIC_SUPABASE_URL}/functions/v1/mcp`;
const ok = (c, m) => { console.log(`${c ? '✔' : '✘'} ${m}`); if (!c) process.exitCode = 1; };

const { data: u } = await admin.auth.admin.createUser({ email: `mcp+${Date.now()}@mpwatcher.test`, password: crypto.randomBytes(16).toString('hex') + 'A1', email_confirm: true });
const uid = u.user.id;
try {
  const { data: m } = await admin.from('memberships').select('org_id').eq('user_id', uid).single();
  const org = m.org_id;
  const token = 'mpw_' + crypto.randomBytes(24).toString('base64url');
  const hash = crypto.createHash('sha256').update(token).digest('hex');
  await admin.from('api_keys').insert({ org_id: org, name: 'prueba', prefix: token.slice(0, 10), hash });

  const call = async (body, tk = token) => {
    const r = await fetch(URL_, { method: 'POST', headers: { Authorization: `Bearer ${tk}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    return { status: r.status, body: await r.json().catch(() => null) };
  };

  // Plan Gratis: la clave existe pero el plan no incluye API
  let r = await call({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } });
  ok(r.status === 401 && /plan/i.test(r.body?.error?.message ?? ''), 'plan Gratis: acceso a la API rechazado');

  await admin.from('subscriptions').update({ plan_code: 'team' }).eq('org_id', org);
  r = await call({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } });
  ok(r.status === 200 && r.body?.result?.serverInfo?.name === 'mpwatcher', `initialize (protocolo ${r.body?.result?.protocolVersion})`);
  r = await call({ jsonrpc: '2.0', method: 'notifications/initialized' });
  ok(r.status === 202, 'notificación sin respuesta (202)');
  r = await call({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
  ok(r.body?.result?.tools?.length === 10, `tools/list: ${r.body?.result?.tools?.length} herramientas`);

  r = await call({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'buscar_licitaciones', arguments: { texto: 'aseo', region: 'Biobío', limite: 2 } } });
  const found = JSON.parse(r.body?.result?.content?.[0]?.text ?? '{}');
  ok(found.licitaciones?.length > 0, `buscar_licitaciones → ${found.licitaciones?.map((l) => l.codigo).join(', ')}`);
  r = await call({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'competidores', arguments: { rubro: 'computadores', limite: 2 } } });
  const comp = JSON.parse(r.body?.result?.content?.[0]?.text ?? '{}');
  ok(comp.competidores?.length > 0, `competidores → ${comp.competidores?.map((c) => c.oferente).join(', ')}`);
  r = await call({ jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'mis_oportunidades', arguments: {} } });
  ok(Array.isArray(JSON.parse(r.body?.result?.content?.[0]?.text ?? 'null')), 'mis_oportunidades (organización sin perfiles → lista vacía)');
  r = await call({ jsonrpc: '2.0', id: 6, method: 'tools/call', params: { name: 'borrar_todo', arguments: {} } });
  ok(r.body?.error?.code === -32602, 'herramienta inexistente rechazada');

  r = await call({ jsonrpc: '2.0', id: 7, method: 'tools/list' }, 'mpw_' + 'x'.repeat(30));
  ok(r.status === 401, 'clave inválida rechazada');
  await admin.from('api_keys').update({ revoked_at: new Date().toISOString() }).eq('org_id', org);
  r = await call({ jsonrpc: '2.0', id: 8, method: 'tools/list' });
  ok(r.status === 401, 'clave revocada rechazada');
} finally {
  const { data: orgs } = await admin.from('organizations').select('id').eq('created_by', uid);
  await admin.auth.admin.deleteUser(uid);
  if (orgs?.length) await admin.from('organizations').delete().in('id', orgs.map((o) => o.id));
  console.log('limpieza: usuario, organización y claves de prueba eliminados');
}
