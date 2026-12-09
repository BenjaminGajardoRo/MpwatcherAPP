// Invoca una Edge Function de cron manualmente: node scripts/invoke.mjs <nombre>
import fs from 'node:fs';
const env = Object.fromEntries(fs.readFileSync(new URL('../.env', import.meta.url), 'utf8').split(/\r?\n/)
  .map((l) => l.match(/^([A-Z0-9_]+)=(.*)$/)).filter(Boolean).map((m) => [m[1], m[2].trim()]));
const name = process.argv[2];
const t = Date.now();
const r = await fetch(`${env.NEXT_PUBLIC_SUPABASE_URL}/functions/v1/${name}`, {
  method: 'POST', headers: { 'x-cron-secret': env.CRON_SECRET, 'Content-Type': 'application/json' }, body: '{}',
});
console.log(name, r.status, `${Date.now() - t}ms`, await r.text());
