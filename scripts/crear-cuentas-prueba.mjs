// Crea (o deja al día) las cuentas de prueba: prueba-gratis = 7 días de prueba (renueva la prueba), prueba-pro = plan Base, prueba-equipo = plan Pro.
// Las claves quedan solo en .env. Uso: node scripts/crear-cuentas-prueba.mjs
import fs from 'node:fs';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
const { createClient } = createRequire(new URL('../package.json', import.meta.url))('@supabase/supabase-js');
const file = new URL('../.env', import.meta.url);
let raw = fs.readFileSync(file, 'utf8');
const get = (k) => raw.match(new RegExp(`^${k}=(.*)$`, 'm'))?.[1].trim();
const opts = { auth: { persistSession: false } };
const admin = createClient(get('NEXT_PUBLIC_SUPABASE_URL'), get('SUPABASE_SECRET_KEY'), opts);
const must = ({ data, error }) => { if (error) throw error; return data; };

for (const [plan, name] of [['free', 'Gratis'], ['pro', 'Pro'], ['team', 'Equipo']]) {
  const K = `TEST_${plan.toUpperCase()}`, email = `prueba-${name.toLowerCase()}@mpwatcher.test`;
  let password = get(`${K}_PASSWORD`);
  if (!password) {
    password = 'Mp' + crypto.randomBytes(9).toString('hex') + '7';
    raw = raw.replace(/\s*$/, '\n') + `${K}_EMAIL=${email}\n${K}_PASSWORD=${password}\n`;
    fs.writeFileSync(file, raw);
  }
  const { users } = must(await admin.auth.admin.listUsers({ perPage: 1000 }));
  const user = users.find((u) => u.email === email) ?? must(await admin.auth.admin.createUser({
    email, password, email_confirm: true, user_metadata: { full_name: `Prueba ${name}`, company_name: `Empresa Prueba ${name}` },
  })).user;
  const { org_id } = must(await admin.from('memberships').select('org_id').eq('user_id', user.id).single());
  const trial = plan === 'free';
  must(await admin.from('subscriptions').update(trial
    ? { plan_code: 'pro', status: 'trialing', trial_ends_at: new Date(Date.now() + 7 * 86400_000).toISOString(), current_period_end: null }
    : { plan_code: plan, status: 'active', trial_ends_at: null, current_period_end: null }).eq('org_id', org_id).is('provider_sub_id', null));
  const sb = createClient(get('NEXT_PUBLIC_SUPABASE_URL'), get('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY'), opts);
  must(await sb.auth.signInWithPassword({ email, password }));
  const real = must(await sb.rpc('my_plan'));
  const profiles = must(await sb.rpc('my_limit', { p_key: 'profiles' }));
  console.log(real === (trial ? 'pro' : plan) ? '✔' : '✘', email, 'ingresa · plan', real, '· perfiles', profiles);
}
