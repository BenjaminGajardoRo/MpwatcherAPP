// Prueba de planes y competencia contra la base real, con cuentas temporales que se borran al final.
// Uso: node tests/competencia.mjs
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
let fails = 0;
const ok = (cond, msg, extra = '') => { console.log(`${cond ? '✔' : '✘'} ${msg}${!cond && extra ? '  → ' + extra : ''}`); if (!cond) fails++; };

const users = [];
async function newUser(tag) {
  const email = `test-${tag}-${Date.now()}@mpwatcher.test`, password = crypto.randomBytes(16).toString('hex') + 'A1';
  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { full_name: 'Prueba', company_name: 'Pyme ' + tag } });
  if (error) throw error;
  users.push(data.user.id);
  const c = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, { auth: { persistSession: false } });
  await c.auth.signInWithPassword({ email, password });
  const { data: m } = await admin.from('memberships').select('org_id').eq('user_id', data.user.id).single();
  return { c, org: m.org_id };
}

try {
  // Cuenta nueva: prueba de 7 días del plan Base
  const nueva = await newUser('nueva');
  const { data: s } = await admin.from('subscriptions').select('plan_code, status, trial_ends_at').eq('org_id', nueva.org).single();
  const dias = (new Date(s.trial_ends_at) - Date.now()) / 86400_000;
  ok(s.plan_code === 'pro' && s.status === 'trialing' && dias > 6.9 && dias < 7.05, 'cuenta nueva: 7 días de prueba del plan Base', JSON.stringify(s));
  ok((await nueva.c.rpc('my_plan')).data === 'pro', 'durante la prueba tiene el plan Base');
  const { data: q } = await nueva.c.rpc('consume_quota', { p_metric: 'chat_messages' });
  ok(q?.allowed === true, 'durante la prueba puede usar el chat');
  ok((await nueva.c.rpc('key_competitors', { p_limit: 5 })).data?.error, 'plan Base no ve competidores clave');
  const ins = await nueva.c.from('tracked_competitors').insert({ org_id: nueva.org, rut: '76116604-2', nombre: 'x' });
  ok(!!ins.error, 'plan Base no puede rastrear');

  // Prueba vencida: sin acceso
  await admin.from('subscriptions').update({ trial_ends_at: new Date(Date.now() - 60_000).toISOString() }).eq('org_id', nueva.org);
  ok((await nueva.c.rpc('my_plan')).data === 'free', 'prueba vencida: queda sin plan');
  const { data: q2 } = await nueva.c.rpc('consume_quota', { p_metric: 'chat_messages' });
  ok(q2?.allowed === false, 'prueba vencida: no puede usar el chat');
  const pr = await nueva.c.from('watch_profiles').insert({ org_id: nueva.org, name: 'X', keywords: ['aseo'] });
  ok(!!pr.error, 'prueba vencida: no puede crear perfiles');

  // Plan Pro: competencia
  const pro = await newUser('pro');
  await admin.from('subscriptions').update({ plan_code: 'team', status: 'active', trial_ends_at: null, current_period_end: new Date(Date.now() + 20 * 86400_000).toISOString() }).eq('org_id', pro.org);
  await admin.from('watch_profiles').insert({ org_id: pro.org, name: 'Aseo', description: 'Aseo y limpieza', keywords: ['aseo', 'limpieza'], regions: [], min_score: 0.4 });
  let t0 = performance.now();
  const { data: key, error: kErr } = await pro.c.rpc('key_competitors', { p_limit: 10 });
  const ms = Math.round(performance.now() - t0);
  ok(!kErr && key?.competidores?.length > 0, `plan Pro: competidores clave (${key?.competidores?.length ?? 0} en ${ms} ms)`, kErr?.message);
  ok(ms < 8000, 'competidores clave responde en menos de 8 s', `${ms} ms`);
  ok((key?.competidores ?? []).every((c) => Number(c.rut.split('-')[0]) >= 50000000), 'no muestra personas naturales');
  const first = key?.competidores?.[0];
  if (first) console.log('   ej.:', first.nombre, first.rut, `${first.ganadas}/${first.ofertas}`);

  t0 = performance.now();
  const { data: det, error: dErr } = await pro.c.rpc('competitor_detail', { p_rut: first?.rut });
  ok(!dErr && det?.resumen && Array.isArray(det.rubros), `ficha de competidor (${Math.round(performance.now() - t0)} ms)`, dErr?.message ?? JSON.stringify(det)?.slice(0, 200));
  ok((await pro.c.rpc('competitor_detail', { p_rut: '12345678-5' })).data?.error, 'ficha de persona natural: rechazada');

  const tr = await pro.c.from('tracked_competitors').insert({ org_id: pro.org, rut: first.rut, nombre: first.nombre });
  ok(!tr.error, 'plan Pro puede rastrear', tr.error?.message);
  const nat = await pro.c.from('tracked_competitors').insert({ org_id: pro.org, rut: '12345678-5', nombre: 'Persona' });
  ok(!!nat.error, 'no puede rastrear personas naturales');
  const { data: mine } = await pro.c.rpc('my_tracked_competitors');
  ok(mine?.length === 1 && mine[0].rut === first.rut, 'lista de rastreados');
  const otra = await nueva.c.from('tracked_competitors').select('rut');
  ok(!otra.data?.length, 'otra empresa no ve los rastreados ajenos');
  const { data: found } = await pro.c.rpc('search_competitors', { p_q: first.nombre.split(' ')[0] });
  ok(found?.length > 0, `buscar empresa por nombre (${found?.length})`);

  // Aviso cuando gana: un competidor con adjudicaciones recientes, rastreado desde antes
  const { data: aw } = await admin.from('tender_awards').select('rut_norm').like('rut_norm', '7_______-_').limit(1);
  const rut = aw[0].rut_norm;
  const ti = await admin.from('tracked_competitors').insert({ org_id: pro.org, rut, nombre: 'Prueba aviso', created_at: new Date(Date.now() - 86400_000 * 3).toISOString() });
  if (ti.error) console.log('   insert:', ti.error.message, rut);
  const { data: n1 } = await admin.rpc('notify_competitor_awards');
  const { data: avisos } = await admin.from('insights').select('title, refs').eq('org_id', pro.org).eq('kind', 'competencia');
  ok(n1 > 0 && avisos.some((a) => a.refs?.rut === rut), `aviso cuando un rastreado gana (${avisos.length})`);
  const { data: n2 } = await admin.rpc('notify_competitor_awards');
  const { count } = await admin.from('insights').select('id', { count: 'exact', head: true }).eq('org_id', pro.org).eq('kind', 'competencia');
  ok(count === avisos.length, 'no repite avisos', `${n2} nuevos`);
  ok(!(await pro.c.rpc('notify_competitor_awards')).data, 'un usuario no puede lanzar los avisos');

  // Pagar durante la prueba no pierde días
  const pay = await newUser('pago');
  const { data: sub0 } = await admin.from('subscriptions').select('trial_ends_at').eq('org_id', pay.org).single();
  const { data: ck } = await admin.from('billing_checkouts').insert({ org_id: pay.org, kind: 'subscription', plan_code: 'team', amount: 45990, provider_sub_id: 'prueba-' + Date.now(), status: 'authorized' }).select('id').single();
  const { data: r } = await admin.rpc('billing_apply_payment', { p_checkout: ck.id, p_payment_id: 'prueba-' + Date.now(), p_status: 'approved', p_amount: 45990, p_currency: 'CLP', p_paid_at: new Date().toISOString() });
  const { data: sub1 } = await admin.from('subscriptions').select('plan_code, status, current_period_end, trial_ends_at').eq('org_id', pay.org).single();
  const esperado = new Date(sub0.trial_ends_at); esperado.setMonth(esperado.getMonth() + 1);
  ok(r === 'aplicado' && sub1.plan_code === 'team' && sub1.status === 'active' && Math.abs(new Date(sub1.current_period_end) - esperado) < 120_000 && !sub1.trial_ends_at,
    'pagar en la prueba: el mes parte al terminar la prueba', JSON.stringify({ r, sub1 }));
} finally {
  for (const uid of users) {
    const { data: orgs } = await admin.from('organizations').select('id').eq('created_by', uid);
    await admin.auth.admin.deleteUser(uid);
    if (orgs?.length) await admin.from('organizations').delete().in('id', orgs.map((o) => o.id));
  }
}
console.log(fails ? `\n${fails} fallas` : '\nTodo bien');
process.exitCode = fails ? 1 : 0;
