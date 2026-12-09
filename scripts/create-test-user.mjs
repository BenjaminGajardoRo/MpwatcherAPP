// Crea (o reutiliza) una cuenta de prueba confirmada y guarda sus credenciales en .env
// (TEST_USER_EMAIL / TEST_USER_PASSWORD). No imprime la contraseña.
import fs from 'node:fs';
import crypto from 'node:crypto';
import { createClient } from '@supabase/supabase-js';

const envPath = new URL('../.env', import.meta.url);
let raw = fs.readFileSync(envPath, 'utf8');
const env = Object.fromEntries(raw.split(/\r?\n/).map((l) => l.match(/^([A-Z0-9_]+)=(.*)$/)).filter(Boolean).map((m) => [m[1], m[2].trim()]));
const admin = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });

const email = env.TEST_USER_EMAIL || 'demo@mpwatcher.test';
const password = env.TEST_USER_PASSWORD || `Demo-${crypto.randomBytes(9).toString('base64url')}1`;

const { data: list } = await admin.auth.admin.listUsers({ perPage: 1000 });
const existing = list.users.find((u) => u.email === email);
if (existing) {
  await admin.auth.admin.updateUserById(existing.id, { password, email_confirm: true });
  console.log('cuenta existente actualizada:', email);
} else {
  const { error } = await admin.auth.admin.createUser({
    email, password, email_confirm: true,
    user_metadata: { full_name: 'Usuario Demo', company_name: 'Pyme Demo SpA' },
  });
  if (error) throw error;
  console.log('cuenta creada:', email);
}

for (const [k, v] of [['TEST_USER_EMAIL', email], ['TEST_USER_PASSWORD', password]]) {
  raw = new RegExp(`^${k}=.*$`, 'm').test(raw) ? raw.replace(new RegExp(`^${k}=.*$`, 'm'), `${k}=${v}`) : `${raw.trimEnd()}\n${k}=${v}\n`;
}
if (!raw.includes('# 8. CUENTA DE PRUEBA')) raw = raw.replace(/\nTEST_USER_EMAIL=/, '\n\n# 8. CUENTA DE PRUEBA (solo desarrollo; creada con scripts/create-test-user.mjs)\nTEST_USER_EMAIL=');
fs.writeFileSync(envPath, raw);
console.log('credenciales guardadas en .env (TEST_USER_EMAIL / TEST_USER_PASSWORD)');
