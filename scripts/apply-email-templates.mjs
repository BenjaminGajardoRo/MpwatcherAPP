// Aplica las plantillas de correo de supabase/templates al proyecto remoto (Supabase Auth).
// Requiere SUPABASE_ACCESS_TOKEN válido en .env. Uso: node scripts/apply-email-templates.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const env = Object.fromEntries(fs.readFileSync(path.join(root, '.env'), 'utf8').split(/\r?\n/)
  .map((l) => l.match(/^([A-Z0-9_]+)=(.*)$/)).filter(Boolean).map((m) => [m[1], m[2].trim()]));

const body = {
  mailer_subjects_confirmation: 'Confirma tu cuenta en MPWatcher',
  mailer_templates_confirmation_content: fs.readFileSync(path.join(root, 'supabase', 'templates', 'confirmacion.html'), 'utf8'),
  mailer_subjects_recovery: 'Crea una contraseña nueva en MPWatcher',
  mailer_templates_recovery_content: fs.readFileSync(path.join(root, 'supabase', 'templates', 'recuperacion.html'), 'utf8'),
};
const url = `https://api.supabase.com/v1/projects/${env.SUPABASE_PROJECT_REF}/config/auth`;
const r = await fetch(url, { method: 'PATCH', headers: { Authorization: `Bearer ${env.SUPABASE_ACCESS_TOKEN}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
if (!r.ok) {
  console.error('Error', r.status, await r.text());
  if (r.status === 401) console.error('→ El SUPABASE_ACCESS_TOKEN del .env no es válido. Genera uno en https://supabase.com/dashboard/account/tokens');
  process.exit(1);
}
const j = await (await fetch(url, { headers: { Authorization: `Bearer ${env.SUPABASE_ACCESS_TOKEN}` } })).json();
console.log('Plantilla aplicada · asunto:', j.mailer_subjects_confirmation, '· token_hash en el enlace:', j.mailer_templates_confirmation_content.includes('{{ .TokenHash }}'));
