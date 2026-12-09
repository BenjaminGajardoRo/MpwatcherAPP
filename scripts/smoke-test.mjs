// Smoke test end-to-end del flujo de usuario contra el proyecto remoto.
// Crea un usuario temporal, valida RLS, crea un perfil, corre el matching y limpia todo.
import fs from 'node:fs';
import crypto from 'node:crypto';
import { createClient } from '@supabase/supabase-js';

const env = Object.fromEntries(fs.readFileSync(new URL('../.env', import.meta.url), 'utf8').split(/\r?\n/)
  .map((l) => l.match(/^([A-Z0-9_]+)=(.*)$/)).filter(Boolean).map((m) => [m[1], m[2].trim()]));
const URL_ = env.NEXT_PUBLIC_SUPABASE_URL;
const admin = createClient(URL_, env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
const anon = createClient(URL_, env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, { auth: { persistSession: false } });

const ok = (cond, msg) => { console.log(`${cond ? '✔' : '✘'} ${msg}`); if (!cond) process.exitCode = 1; };
const email = `smoke+${Date.now()}@mpwatcher.test`;
const password = crypto.randomBytes(18).toString('base64url') + '1a';

const { data: created, error: ce } = await admin.auth.admin.createUser({
  email, password, email_confirm: true, user_metadata: { full_name: 'Smoke Test', company_name: 'Pyme de Prueba SpA' },
});
if (ce) throw ce;
const uid = created.user.id;
try {
  // Anónimo no ve licitaciones ni perfiles
  const { data: anonT } = await anon.from('tenders').select('codigo').limit(1);
  ok((anonT ?? []).length === 0, 'anónimo no puede leer licitaciones (RLS)');

  const user = createClient(URL_, env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, { auth: { persistSession: false } });
  const { error: se } = await user.auth.signInWithPassword({ email, password });
  ok(!se, 'login con email/contraseña');

  const { data: mem } = await user.from('memberships').select('org_id, role, organizations(razon_social)').single();
  ok(mem?.role === 'owner' && mem.organizations.razon_social === 'Pyme de Prueba SpA', 'trigger de alta creó org + membresía owner');
  const { data: sub } = await user.from('subscriptions').select('plan_code, status, trial_ends_at').single();
  const dias = (new Date(sub?.trial_ends_at) - Date.now()) / 86400_000;
  ok(sub?.plan_code === 'pro' && sub.status === 'trialing' && dias > 6.9 && dias < 7.05, 'cuenta nueva: prueba gratis de 7 días del plan Base');

  const { data: tz } = await user.from('tenders').select('codigo').limit(1);
  ok((tz ?? []).length === 1, 'usuario autenticado puede leer licitaciones');

  const profile = {
    org_id: mem.org_id, name: 'Maderas y construcción',
    description: 'Vendemos madera dimensionada, tablones, vigas y materiales de construcción para obras públicas.',
    keywords: ['madera', 'tablones', 'construcción'], regions: [], tipos: [], min_score: 0.35,
    unspsc: ['1112'],  // filtro avanzado: el plan Base lo conserva
  };
  const { data: wp, error: we } = await user.from('watch_profiles').insert(profile).select('id, unspsc').single();
  ok(!we && wp.unspsc.length === 1, 'perfil creado con filtros avanzados (plan Base)');

  // Prueba vencida: queda sin plan y no puede crear más perfiles
  await admin.from('subscriptions').update({ trial_ends_at: new Date(Date.now() - 60_000).toISOString() }).eq('org_id', mem.org_id);
  const { error: le2 } = await user.from('watch_profiles').insert({ ...profile, name: 'Segundo' });
  ok(le2?.message?.includes('PLAN_LIMIT:profiles'), 'prueba vencida: no puede crear más perfiles');
  await admin.from('subscriptions').update({ trial_ends_at: new Date(Date.now() + 7 * 86400_000).toISOString() }).eq('org_id', mem.org_id);

  // Embedding del perfil (como lo hace la server action)
  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${env.GEMINI_EMBEDDING_MODEL}:embedContent`, {
    method: 'POST', headers: { 'x-goog-api-key': env.GEMINI_API_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ content: { parts: [{ text: `${profile.description}\nPalabras clave: ${profile.keywords.join(', ')}` }] }, taskType: 'RETRIEVAL_QUERY', outputDimensionality: Number(env.GEMINI_EMBEDDING_DIM) }),
  });
  const emb = (await r.json()).embedding.values;
  const { error: ue } = await user.from('watch_profiles').update({ embedding: `[${emb.join(',')}]` }).eq('id', wp.id);
  ok(!ue, `embedding del perfil guardado (${emb.length} dims)`);

  const t0 = Date.now();
  // Igual que la app: el perfil se guarda con la sesión del usuario y la búsqueda inicial corre con la clave de servicio
  const { data: n, error: me } = await admin.rpc('match_profile', { p_profile_id: wp.id });
  ok(!me, `match_profile ejecutado en ${Date.now() - t0} ms → ${n} coincidencias`);

  const { data: matches } = await user.from('matches')
    .select('score, score_detail, tenders(codigo, nombre)').order('score', { ascending: false }).limit(5);
  for (const m of matches ?? []) console.log(`   ${(m.score * 100).toFixed(0).padStart(3)}%  ${m.tenders.codigo}  ${m.tenders.nombre.slice(0, 70)}  ${JSON.stringify(m.score_detail.keyword_hits)}`);

  const { error: ie } = await user.rpc('match_tender', { p_codigo: 'x' });
  ok(!!ie, 'funciones internas del pipeline no son ejecutables por usuarios');
} finally {
  const { data: orgs } = await admin.from('organizations').select('id').eq('created_by', uid);
  await admin.auth.admin.deleteUser(uid);
  if (orgs?.length) await admin.from('organizations').delete().in('id', orgs.map((o) => o.id));
  console.log('limpieza: usuario y organización de prueba eliminados');
}
