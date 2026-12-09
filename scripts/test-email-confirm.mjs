// Prueba el flujo de confirmación de correo sin enviar correos reales:
// genera el enlace con la API de administración y lo abre SIN las cookies del registro
// (como si el usuario abriera el correo en el celular). Limpia todo al terminar.
import fs from 'node:fs';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { createClient } = createRequire(path.join(root, 'package.json'))('@supabase/supabase-js');
const env = Object.fromEntries(fs.readFileSync(path.join(root, '.env'), 'utf8').split(/\r?\n/)
  .map((l) => l.match(/^([A-Z0-9_]+)=(.*)$/)).filter(Boolean).map((m) => [m[1], m[2].trim()]));
const BASE = process.argv[2] ?? 'http://localhost:3000';
const admin = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
const ok = (c, m) => { console.log(`${c ? '✔' : '✘'} ${m}`); if (!c) process.exitCode = 1; };

// Navegador simulado: guarda cookies y sigue redirecciones manualmente
const jar = new Map();
async function visit(url, max = 5) {
  let current = url;
  const hops = [];
  for (let i = 0; i < max; i++) {
    const r = await fetch(current, { redirect: 'manual', headers: { cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; ') } });
    for (const c of r.headers.getSetCookie?.() ?? []) {
      const [pair] = c.split(';'); const [k, ...v] = pair.split('='); const val = v.join('=');
      if (/max-age=0|expires=thu, 01 jan 1970/i.test(c) || !val) jar.delete(k); else jar.set(k, val);
    }
    const loc = r.headers.get('location');
    hops.push(`${r.status} ${new URL(current).pathname}`);
    if (!loc) return { status: r.status, url: current, html: await r.text(), hops };
    current = new URL(loc, current).toString();
  }
  return { status: 0, url: current, html: '', hops };
}
const text = (h) => h.replace(/<script[\s\S]*?<\/script>/g, '').replace(/<!--[\s\S]*?-->/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').replace(/ ([,.!])/g, '$1');

const email = `confirm+${Date.now()}@mpwatcher.test`;
const { data, error } = await admin.auth.admin.generateLink({
  type: 'signup', email, password: crypto.randomBytes(12).toString('hex') + 'A1',
  options: { redirectTo: `${BASE}/auth/confirm?next=/perfiles/nuevo`, data: { full_name: 'Camila Prueba', company_name: 'Pyme Confirmación SpA' } },
});
if (error) throw error;
const uid = data.user.id;
try {
  // Mismo enlace que arma la plantilla: {{ .RedirectTo }}&token_hash=…&type=email
  const link = `${BASE}/auth/confirm?next=/perfiles/nuevo&token_hash=${data.properties.hashed_token}&type=email`;
  const r1 = await visit(link);
  const t1 = text(r1.html);
  ok(r1.url.includes('/auth/confirmado') && r1.status === 200, `enlace abierto en "otro dispositivo" → ${r1.hops.join(' → ')}`);
  ok(t1.includes('Cuenta confirmada, Camila'), 'pantalla de bienvenida con el nombre del usuario');
  ok(t1.includes('Pyme Confirmación SpA'), 'muestra la empresa');
  const { data: u } = await admin.auth.admin.getUserById(uid);
  ok(!!u.user.email_confirmed_at, 'correo marcado como confirmado en Supabase');

  // Reutilizar el enlace con la sesión ya iniciada → sigue a la bienvenida, sin error
  const r2 = await visit(link);
  ok(r2.url.includes('/auth/confirmado'), `segundo clic con sesión iniciada → ${r2.hops.join(' → ')}`);

  // El mismo enlace en un navegador sin sesión → pantalla de error amable
  jar.clear();
  const r3 = await visit(link);
  ok(r3.url.includes('/auth/error') && text(r3.html).includes('Enviarme un enlace nuevo'), `enlace ya usado sin sesión → ${r3.hops.join(' → ')}`);

  const r4 = await visit(`${BASE}/auth/confirm?token_hash=invalido&type=email`);
  ok(r4.url.includes('/auth/error'), `token inválido → ${r4.hops.join(' → ')}`);

  const r5 = await visit(`${BASE}/auth/callback?code=codigo-sin-verificador&next=/perfiles/nuevo`);
  ok(r5.url.includes('/auth/error?motivo=otro-navegador') && text(r5.html).includes('otro navegador'), `enlace antiguo (PKCE) en otro navegador → ${r5.hops.join(' → ')}`);

  const r6 = await visit(`${BASE}/registro/revisa-tu-correo`);
  ok(r6.status === 200 && text(r6.html).includes('Revisa tu correo'), 'pantalla "Revisa tu correo" disponible');
} finally {
  const { data: orgs } = await admin.from('organizations').select('id').eq('created_by', uid);
  await admin.auth.admin.deleteUser(uid);
  if (orgs?.length) await admin.from('organizations').delete().in('id', orgs.map((o) => o.id));
  console.log('limpieza: usuario de prueba eliminado');
}
