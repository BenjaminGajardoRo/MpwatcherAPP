// Ejecuta SQL contra el proyecto remoto vía Management API.
// Uso: node scripts/sql.mjs "select 1"   |   node scripts/sql.mjs -f archivo.sql
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const env = Object.fromEntries(
  fs.readFileSync(path.join(root, '.env'), 'utf8').split(/\r?\n/)
    .map((l) => l.match(/^([A-Z0-9_]+)=(.*)$/)).filter(Boolean).map((m) => [m[1], m[2].trim()]),
);
const args = process.argv.slice(2);
const query = args[0] === '-f' ? fs.readFileSync(args[1], 'utf8') : args.join(' ');
const res = await fetch(`https://api.supabase.com/v1/projects/${env.SUPABASE_PROJECT_REF}/database/query`, {
  method: 'POST',
  headers: { Authorization: `Bearer ${env.SUPABASE_ACCESS_TOKEN}`, 'Content-Type': 'application/json' },
  body: JSON.stringify({ query }),
});
const body = await res.text();
console.log(res.status, body.length > 4000 ? body.slice(0, 4000) + '…' : body);
process.exit(res.ok ? 0 : 1);
