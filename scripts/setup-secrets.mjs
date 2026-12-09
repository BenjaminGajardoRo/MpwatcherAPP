// Carga secretos en Supabase Vault (para pg_cron) y en las Edge Functions.
// Idempotente. No imprime valores.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const env = Object.fromEntries(
  fs.readFileSync(path.join(root, '.env'), 'utf8').split(/\r?\n/)
    .map((l) => l.match(/^([A-Z0-9_]+)=(.*)$/)).filter(Boolean).map((m) => [m[1], m[2].trim()]),
);
const api = `https://api.supabase.com/v1/projects/${env.SUPABASE_PROJECT_REF}`;
const headers = { Authorization: `Bearer ${env.SUPABASE_ACCESS_TOKEN}`, 'Content-Type': 'application/json' };

const lit = (s) => `'${String(s).replace(/'/g, "''")}'`;
const vault = { project_url: env.NEXT_PUBLIC_SUPABASE_URL, cron_secret: env.CRON_SECRET };
const sql = Object.entries(vault).map(([name, value]) => `
  do $$ begin
    if exists (select 1 from vault.secrets where name = ${lit(name)}) then
      perform vault.update_secret((select id from vault.secrets where name = ${lit(name)}), ${lit(value)});
    else
      perform vault.create_secret(${lit(value)}, ${lit(name)});
    end if;
  end $$;`).join('\n');
let r = await fetch(`${api}/database/query`, { method: 'POST', headers, body: JSON.stringify({ query: sql }) });
console.log('vault:', r.status, r.ok ? 'ok' : await r.text());

const fnKeys = [
  'CRON_SECRET', 'GEMINI_API_KEY', 'GEMINI_MODEL_FAST', 'GEMINI_MODEL_DEEP', 'GEMINI_MODEL_DEEP_FALLBACK', 'GEMINI_MODEL_CHAT', 'GEMINI_MODEL_ENRICH', 'GEMINI_DAILY_ENRICH_CALLS',
  'GEMINI_EMBEDDING_MODEL', 'GEMINI_EMBEDDING_DIM', 'MP_API_TICKET', 'MP_API_BASE_URL', 'MP_DAILY_BUDGET',
  'RESEND_API_KEY', 'EMAIL_FROM', 'NEXT_PUBLIC_VAPID_PUBLIC_KEY', 'VAPID_PRIVATE_KEY', 'VAPID_SUBJECT',
  'NEXT_PUBLIC_SITE_URL',
];
const secrets = fnKeys.filter((k) => env[k]).map((k) => ({ name: k, value: env[k] }));
r = await fetch(`${api}/secrets`, { method: 'POST', headers, body: JSON.stringify(secrets) });
console.log('function secrets:', r.status, r.ok ? secrets.map((s) => s.name).join(', ') : await r.text());
