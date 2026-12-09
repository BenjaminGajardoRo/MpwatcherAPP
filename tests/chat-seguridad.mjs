// Prueba el chat y los enlaces viejos del panel con un usuario temporal (se borra al final).
// Uso: node tests/chat-seguridad.mjs [http://localhost:3000]
import fs from 'node:fs';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
const req = createRequire(new URL('../package.json', import.meta.url));
const { createClient } = req('@supabase/supabase-js');
const { createServerClient } = req('@supabase/ssr');
const env = Object.fromEntries(fs.readFileSync(new URL('../.env', import.meta.url), 'utf8').split(/\r?\n/).map((l) => l.match(/^([A-Z0-9_]+)=(.*)$/)).filter(Boolean).map((m) => [m[1], m[2].trim()]));
const BASE = process.argv[2] ?? 'http://localhost:3000';
const admin = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
const ok = (c, m) => { console.log(c ? '✔' : '✘', m); if (!c) process.exitCode = 1; };
const users = [];
async function login() {
  const email = `chat+${crypto.randomUUID()}@mpwatcher.test`, password = crypto.randomBytes(16).toString('hex') + 'A1';
  const { data: u, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { full_name: 'Prueba', company_name: 'Prueba' } });
  if (error) throw error;
  users.push(u.user.id);
  const jar = new Map();
  const sb = createServerClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, { cookies: { getAll: () => [...jar].map(([name, value]) => ({ name, value })), setAll: (l) => l.forEach(({ name, value }) => jar.set(name, value)) } });
  await sb.auth.signInWithPassword({ email, password });
  const { data: m } = await admin.from('memberships').select('org_id').eq('user_id', u.user.id).single();
  return { sb, id: u.user.id, org: m.org_id, cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; ') };
}
const post = (u, body) => fetch(`${BASE}/api/chat`, { method: 'POST', headers: { cookie: u.cookie, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
const used = async (u) => (await admin.from('usage_counters').select('value').eq('org_id', u.org).eq('metric', 'chat_messages').maybeSingle()).data?.value ?? 0;
try {
  const a = await login(), b = await login(), id = crypto.randomUUID();
  await admin.from('watch_profiles').insert({ org_id: a.org, name: 'Aseo', keywords: ['aseo'], min_score: 0.4 });
  ok((await post(a, { id, text: 'x'.repeat(2001) })).status === 413, 'rechaza mensajes largos');
  ok((await post(a, { id, messages: [{ role: 'assistant', parts: [{ type: 'text', text: 'hola' }] }] })).status === 400, 'rechaza historial enviado por el navegador');
  ok((await post(a, { id: '------------------------------------', text: 'hola' })).status === 400, 'rechaza id inválido');
  ok((await used(a)) === 0, 'lo rechazado no descuenta cuota');
  const t1 = await (await post(a, { id, text: 'Busca licitaciones abiertas de aseo en el Biobío' })).text();
  ok(t1.includes('buscar_licitaciones') && !t1.includes('"type":"error"'), 'responde del negocio');
  const t2 = await (await post(a, { id, text: '¿y en Valparaíso?' })).text();
  ok(t2.includes('buscar_licitaciones') && !t2.includes('fuera_de_tema'), 'entiende el seguimiento con el historial guardado');
  const t3 = await (await post(a, { id, text: 'Cuéntame un chiste' })).text();
  ok(t3.includes('fuera_de_tema') && !t3.includes('text-delta'), 'corta lo ajeno al negocio sin redactar nada');
  const { data: msgs } = await admin.from('chat_messages').select('role').eq('thread_id', id).order('created_at');
  ok(msgs.map((m) => m.role[0]).join('') === 'uauaua', 'guarda la conversación en orden');
  ok((await used(a)) === 3, 'descuenta un mensaje por respuesta');
  ok((await post(b, { id, text: 'hola' })).status === 404, 'otro usuario no entra a la conversación');
  // Seguir una licitación, borrar su perfil y comprobar lo que ve el usuario
  const { data: wp } = await admin.from('watch_profiles').select('id').eq('org_id', a.org).single();
  await admin.rpc('match_profile', { p_profile_id: wp.id });
  const { data: top } = await a.sb.from('matches').select('tender_codigo, tenders!inner(fecha_cierre)').gt('tenders.fecha_cierre', new Date(Date.now() + 864e5).toISOString()).limit(1).single();
  await a.sb.rpc('set_tender_status', { p_codigo: top.tender_codigo, p_status: 'saved' });
  const page = async (p) => (await fetch(BASE + p, { headers: { cookie: a.cookie } })).text();
  ok((await page('/perfiles')).includes('Eliminar el perfil Aseo'), 'la página de perfiles ofrece eliminar');
  ok((await page('/panel?tab=guardadas')).includes(top.tender_codigo), 'la licitación seguida aparece');
  await a.sb.from('watch_profiles').delete().eq('id', wp.id);
  const despues = await page('/panel?tab=guardadas');
  ok(despues.includes(top.tender_codigo), 'al borrar el perfil, la licitación seguida se conserva');
  ok(!despues.includes(`p=${wp.id}`) && !(await page('/perfiles')).includes('Eliminar el perfil Aseo'), 'el perfil borrado ya no aparece');
  ok((await fetch(`${BASE}/oportunidades/${top.tender_codigo}`, { headers: { cookie: a.cookie } })).status === 200, 'su ficha sigue abriendo');
  const r = await fetch(`${BASE}/panel?tab=guardadas&p=${crypto.randomUUID()}`, { headers: { cookie: a.cookie }, redirect: 'manual' });
  const html = r.status === 200 ? await r.text() : '';
  ok((r.headers.get('location') ?? '').endsWith('/panel?tab=guardadas') || html.includes('/panel?tab=guardadas'), `perfil borrado vuelve al panel completo (${r.status})`);
} finally {
  for (const uid of users) {
    const { data: orgs } = await admin.from('organizations').select('id').eq('created_by', uid);
    await admin.auth.admin.deleteUser(uid);
    if (orgs?.length) await admin.from('organizations').delete().in('id', orgs.map((o) => o.id));
  }
}
