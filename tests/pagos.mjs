// Recorrido completo de pagos contra un Mercado Pago SIMULADO (sin cobros). Crea un usuario temporal y lo borra.
// 1) node tests/pagos.mjs   2) el sitio debe correr con MERCADOPAGO_API_URL=http://localhost:3199,
//    MERCADOPAGO_ACCESS_TOKEN=prueba y MERCADOPAGO_WEBHOOK_SECRET=secreto-prueba
import fs from 'node:fs';
import http from 'node:http';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
const req = createRequire(new URL('../package.json', import.meta.url));
const { createClient } = req('@supabase/supabase-js');
const { createServerClient } = req('@supabase/ssr');
const env = Object.fromEntries(fs.readFileSync(new URL('../.env', import.meta.url), 'utf8').split(/\r?\n/).map((l) => l.match(/^([A-Z0-9_]+)=(.*)$/)).filter(Boolean).map((m) => [m[1], m[2].trim()]));
const BASE = process.argv[2] ?? 'http://localhost:3100', SECRET = 'secreto-prueba';
const admin = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
const ok = (c, m) => { console.log(c ? '✔' : '✘', m); if (!c) process.exitCode = 1; };
// Los números de pago son únicos en la base: se usa uno nuevo por ejecución
const N = String(Date.now());
const fake = { subs: {}, invoices: {}, payments: {}, puts: [], down: false };
const server = http.createServer((q, r) => {
  let b = ''; q.on('data', (d) => (b += d)); q.on('end', () => {
    const u = new URL(q.url, 'http://x'), send = (c, o) => { r.writeHead(c, { 'Content-Type': 'application/json' }); r.end(JSON.stringify(o)); };
    if (fake.down) return send(500, {});
    const id = decodeURIComponent(u.pathname.split('/').pop());
    if (q.method === 'PUT') { fake.puts.push([id, JSON.parse(b)]); const j = JSON.parse(b); Object.assign(fake.subs[id], j.status ? { status: j.status } : {}, j.auto_recurring ? { auto_recurring: j.auto_recurring } : {}); return send(200, fake.subs[id]); }
    if (u.pathname === '/preapproval/search') return send(200, { results: Object.values(fake.subs).filter((x) => x.preapproval_plan_id === u.searchParams.get('preapproval_plan_id')) });
    if (u.pathname === '/authorized_payments/search') {
      // Igual que la API real: rechaza "limit" y entrega páginas de 12
      if (u.searchParams.has('limit')) return send(400, { message: 'Invalid value for limit' });
      const all = fake.invoices[u.searchParams.get('preapproval_id')] ?? [], from = Number(u.searchParams.get('offset') ?? 0);
      return send(200, { results: all.slice(from, from + 12), paging: { total: all.length } });
    }
    const o = u.pathname.startsWith('/preapproval/') ? fake.subs[id] : u.pathname.startsWith('/v1/payments/') ? fake.payments[id]
      : Object.values(fake.invoices).flat().find((x) => String(x.id) === id);
    send(o ? 200 : 404, o ?? {});
  });
}).listen(3199);
const hook = async (type, id, o = {}) => {
  const ts = String(Date.now()), rid = crypto.randomUUID();
  const v1 = crypto.createHmac('sha256', o.secret ?? SECRET).update(`id:${o.signed ?? id};request-id:${rid};ts:${ts};`).digest('hex');
  return (await fetch(`${BASE}/api/pagos/webhook?data.id=${id}&type=${type}`, { method: 'POST', headers: { 'x-request-id': rid, ...(o.nosig ? {} : { 'x-signature': `ts=${ts},v1=${v1}` }) }, body: '{}' })).status;
};
const email = `pagos+${N}@mpwatcher.test`, password = crypto.randomBytes(16).toString('hex') + 'A1';
const { data: u } = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { full_name: 'Prueba', company_name: 'Prueba' } });
let org;
try {
  org = (await admin.from('memberships').select('org_id').eq('user_id', u.user.id).single()).data.org_id;
  // Parte con la prueba gratis ya vencida (sin plan)
  await admin.from('subscriptions').update({ trial_ends_at: new Date(Date.now() - 60_000).toISOString() }).eq('org_id', org);
  const jar = new Map();
  const sb = createServerClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, { cookies: { getAll: () => [...jar].map(([name, value]) => ({ name, value })), setAll: (l) => l.forEach(({ name, value }) => jar.set(name, value)) } });
  await sb.auth.signInWithPassword({ email, password });
  const cookie = [...jar].map(([k, v]) => `${k}=${v}`).join('; ');
  const page = async (q = '') => (await fetch(`${BASE}/cuenta/plan${q}`, { headers: { cookie } })).text();
  const plan = async () => (await sb.rpc('my_plan')).data;
  const checkout = async (o) => (await admin.from('billing_checkouts').insert({ org_id: org, created_by: u.user.id, ...o }).select('id').single()).data.id;
  const S = `sub${N}`;
  const c = await checkout({ kind: 'subscription', plan_code: 'pro', amount: 24990, provider_plan_id: 'plan' + N });
  fake.subs[S] = { id: S, status: 'pending', preapproval_plan_id: 'plan' + N, date_created: '2026-12-04T10:00:00Z' };
  fake.subs['x' + S] = { id: 'x' + S, status: 'pending', preapproval_plan_id: 'plan' + N, date_created: '2026-12-04T10:01:00Z' };
  const html = await page();
  ok(html.includes('Contratar ') && html.includes('24.990'), 'la página ofrece contratar');
  const rc = await fetch(`${BASE}/contratar/pro`, { headers: { cookie }, redirect: 'manual' });
  ok(rc.headers.get('location') === '/cuenta/plan?contratar=pro', 'la portada lleva al plan si hay sesión');
  ok((await page('?contratar=pro')).includes('Contratar ') && !(await page()).includes('Correo de tu cuenta'), 'contratar no pide correo');
  ok(await hook('subscription_preapproval', S, { nosig: true }) === 401, 'aviso sin firma: rechazado');
  ok(await hook('subscription_preapproval', S, { secret: 'otra' }) === 401, 'firma falsa: rechazado');
  ok(await hook('subscription_preapproval', S, { signed: 'otro' }) === 401, 'firma de otro aviso: rechazado');
  ok(await hook('payment', '123456') === 200, 'aviso de prueba de Mercado Pago: aceptado');
  fake.subs[S].status = 'authorized';
  ok(await hook('subscription_preapproval', S) === 200 && await plan() === 'free', 'autorizar sin pagar no activa');
  ok((await admin.from('billing_checkouts').select('provider_sub_id').eq('id', c).single()).data.provider_sub_id === S, 'reconoce quién pagó por su enlace');
  fake.subs['x' + S].status = 'authorized'; await hook('subscription_preapproval', 'x' + S);
  ok(fake.subs['x' + S].status === 'cancelled' && fake.subs[S].status === 'authorized', 'si otra persona usa el mismo enlace, se cancela');
  ok((await page()).includes('confirmando tu pago'), 'muestra que se está confirmando');
  const pay = (id, st, amount = 24990, extra = {}) => { fake.payments[id] = { id, status: st, transaction_amount: amount, currency_id: 'CLP', date_approved: st === 'approved' ? new Date().toISOString() : null, ...extra }; };
  pay(`${N}1`, 'rejected'); fake.invoices[S] = [{ id: `${N}91`, preapproval_id: S, payment: { id: `${N}1` } }];
  ok(await hook('subscription_authorized_payment', `${N}91`) === 200 && await plan() === 'free', 'pago rechazado no activa');
  pay(`${N}2`, 'approved'); fake.invoices[S].push({ id: `${N}92`, preapproval_id: S, payment: { id: `${N}2` } });
  fake.down = true; ok(await hook('subscription_authorized_payment', `${N}92`) === 500, 'si Mercado Pago cae, pide reintento'); fake.down = false;
  ok(await hook('subscription_authorized_payment', `${N}92`) === 200 && await plan() === 'pro', 'pago aprobado activa Pro');
  const end = async () => (await admin.from('subscriptions').select('current_period_end').eq('org_id', org).single()).data.current_period_end;
  const e1 = await end();
  await Promise.all([1, 2, 3, 4].map(() => hook('subscription_authorized_payment', `${N}92`)));
  ok(await end() === e1, 'avisos repetidos a la vez no regalan meses');
  const c2 = await checkout({ kind: 'subscription', plan_code: 'pro', amount: 24990, provider_sub_id: S + 'b' });
  fake.subs[S + 'b'] = { id: S + 'b', status: 'authorized', external_reference: c2 };
  await hook('subscription_preapproval', S + 'b');
  ok(fake.subs[S + 'b'].status === 'cancelled' && fake.subs[S].status === 'authorized', 'segunda suscripción: se cancela sola');
  ok((await page()).includes('Subir a '), 'ofrece subir de plan');
  const up = await checkout({ kind: 'upgrade', plan_code: 'team', amount: 24000, provider_sub_id: 'pref' + N, target_sub_id: S });
  pay(`${N}3`, 'approved', 100, { external_reference: up });
  await hook('payment', `${N}3`); ok(await plan() === 'pro', 'pagar menos no sube de plan');
  pay(`${N}4`, 'approved', 24000, { external_reference: up });
  ok((await page(`?pago=1&payment_id=${N}4`)).includes('Tu plan es <strong>Pro') && await plan() === 'team', 'la diferencia pagada sube a Pro');
  ok(fake.puts.some(([i, b]) => i === S && b.auto_recurring?.transaction_amount === 45990), 'el próximo cobro queda en $45.990');
  fake.subs[S].status = 'cancelled';
  await hook('subscription_preapproval', S);
  ok(await plan() === 'team' && (await page()).includes('Cancelaste la renovación'), 'al cancelar mantiene lo pagado');
  fake.payments[`${N}2`].status = 'refunded'; fake.payments[`${N}4`].status = 'refunded';
  await hook('payment', `${N}4`); await hook('payment', `${N}2`);
  ok(await plan() === 'free', 'devolución: queda sin plan');
  ok(JSON.stringify((await sb.from('payments').select('*')).data).length > 2 && (await createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY).from('payments').select('*')).error, 'cada empresa ve solo sus pagos');
} finally {
  await admin.from('payments').delete().eq('org_id', org);
  await admin.from('organizations').delete().eq('id', org);
  await admin.auth.admin.deleteUser(u.user.id);
  server.close();
}
