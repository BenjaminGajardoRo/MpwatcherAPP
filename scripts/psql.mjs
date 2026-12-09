// Ejecuta SQL directo contra la base (conexión por pooler con la contraseña de la BD).
// Útil cuando el token de administración no está disponible. Uso: node scripts/psql.mjs "select 1"
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { Client } = createRequire(path.join(root, 'package.json'))('pg');
const env = Object.fromEntries(fs.readFileSync(path.join(root, '.env'), 'utf8').split(/\r?\n/)
  .map((l) => l.match(/^([A-Z0-9_]+)=(.*)$/)).filter(Boolean).map((m) => [m[1], m[2].trim()]));
const url = new URL(fs.readFileSync(path.join(root, 'supabase', '.temp', 'pooler-url'), 'utf8').trim());
url.password = encodeURIComponent(env.SUPABASE_DB_PASSWORD);
const client = new Client({ connectionString: url.toString(), ssl: { rejectUnauthorized: false } });
client.on('notice', (n) => console.log('NOTICE:', n.message));
await client.connect();
try {
  const sql = process.argv[2] === '-f' ? fs.readFileSync(process.argv[3], 'utf8') : process.argv.slice(2).join(' ');
  const res = await client.query(sql);
  const out = (Array.isArray(res) ? res : [res]).filter((r) => r.rows?.length).map((r) => r.rows);
  console.log(JSON.stringify(out.length === 1 ? out[0] : out, null, 1));
} finally {
  await client.end();
}
