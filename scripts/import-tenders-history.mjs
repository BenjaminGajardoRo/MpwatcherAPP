// Importa el histórico de licitaciones con TODAS sus ofertas desde los datos abiertos de ChileCompra,
// agregado para caber en el plan gratuito de Supabase:
//   hist_tenders: 1 fila por licitación   ·   hist_bids: 1 fila por (licitación, oferente)
// Uso: node scripts/import-tenders-history.mjs <lic_AAAA-M.csv> [--dry-run]
// Fuente: https://transparenciachc.blob.core.windows.net/lic-da/AAAA-M.zip (CSV ';', Latin-1, 1 fila por oferta e ítem)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { createClient } = createRequire(path.join(root, 'package.json'))('@supabase/supabase-js');
const env = Object.fromEntries(fs.readFileSync(path.join(root, '.env'), 'utf8').split(/\r?\n/)
  .map((l) => l.match(/^([A-Z0-9_]+)=(.*)$/)).filter(Boolean).map((m) => [m[1], m[2].trim()]));

const args = process.argv.slice(2);
const csvPath = args.find((a) => !a.startsWith('--'));
const dryRun = args.includes('--dry-run');
if (!csvPath) { console.error('Uso: node scripts/import-tenders-history.mjs <lic_AAAA-M.csv> [--dry-run]'); process.exit(1); }
const periodo = path.basename(csvPath).match(/(\d{4})-(\d{1,2})/)?.slice(1).map((x, i) => (i ? x.padStart(2, '0') : x)).join('-') ?? null;

const normRut = (r) => { const c = String(r ?? '').replace(/[^0-9kK]/g, '').toUpperCase(); return c.length >= 8 ? `${c.slice(0, -1)}-${c.slice(-1)}` : null; };
const num = (v) => { if (!v || v === 'NA') return 0; const n = Number(String(v).replace(',', '.')); return Number.isFinite(n) ? n : 0; };
const clean = (v) => (v === undefined || v === 'NA' ? '' : String(v).trim());
const date = (v) => { const m = clean(v).match(/^(\d{4}-\d{2}-\d{2})/); return m ? m[1] : null; };

// Parser CSV en streaming (';', comillas dobles con escape "")
async function* rows(file) {
  const stream = fs.createReadStream(file, { encoding: 'latin1', highWaterMark: 1 << 20 });
  let field = '', row = [], inQ = false, pendingQuote = false;
  for await (const chunk of stream) {
    for (let i = 0; i < chunk.length; i++) {
      const ch = chunk[i];
      if (pendingQuote) { pendingQuote = false; if (ch === '"') { field += '"'; continue; } inQ = false; }
      if (inQ) { if (ch === '"') pendingQuote = true; else field += ch; continue; }
      if (ch === '"') { inQ = true; continue; }
      if (ch === ';') { row.push(field); field = ''; continue; }
      if (ch === '\n' || ch === '\r') {
        if (ch === '\r' && chunk[i + 1] === '\n') i++;
        row.push(field); field = '';
        if (row.length > 1) yield row;
        row = [];
        continue;
      }
      field += ch;
    }
  }
  if (field || row.length) { row.push(field); yield row; }
}

const t0 = Date.now();
const tenders = new Map();
const bids = new Map();
const names = new Map();
let header, n = 0;
for await (const r of rows(csvPath)) {
  if (!header) { header = Object.fromEntries(r.map((h, i) => [h.trim(), i])); continue; }
  n++;
  const g = (k) => r[header[k]];
  const codigo = clean(g('CodigoExterno'));
  if (!codigo) continue;

  let t = tenders.get(codigo);
  if (!t) {
    t = {
      codigo, nombre: clean(g('Nombre')).slice(0, 160), organismo_codigo: clean(g('CodigoOrganismo')),
      organismo: clean(g('NombreOrganismo')).slice(0, 120), region: clean(g('RegionUnidad')) || null, tipo: clean(g('Tipo')) || null,
      estado: clean(g('Estado')) || null, fecha_publicacion: date(g('FechaPublicacion')), fecha_adjudicacion: date(g('FechaAdjudicacion')),
      numero_oferentes: Math.round(num(g('NumeroOferentes'))) || null, monto_estimado: num(g('MontoEstimado')) || null,
      rubros: new Map(), monto_adjudicado: 0, periodo,
    };
    tenders.set(codigo, t);
  }
  const rubro = clean(g('CodigoProductoONU')).slice(0, 4);
  if (/^\d{4}$/.test(rubro)) t.rubros.set(rubro, (t.rubros.get(rubro) ?? 0) + 1);

  const rut = normRut(g('RutProveedor'));
  if (!rut) continue;
  const key = `${codigo}|${rut}`;
  let b = bids.get(key);
  if (!b) { b = { tender_codigo: codigo, rut, monto_ofertado: 0, monto_adjudicado: 0, gano: false }; bids.set(key, b); }
  b.monto_ofertado += num(g('Valor Total Ofertado'));
  const seleccionada = /^selecci/i.test(clean(g('Oferta seleccionada')));
  if (seleccionada) {
    b.gano = true;
    const adj = num(g('MontoLineaAdjudica'));
    b.monto_adjudicado += adj;
    t.monto_adjudicado += adj;
  }
  if (!names.has(rut)) names.set(rut, (clean(g('RazonSocialProveedor')) || clean(g('NombreProveedor'))).slice(0, 120));
}
const tenderRows = [...tenders.values()].map(({ rubros, ...t }) => ({
  ...t,
  rubro: [...rubros.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null,
  monto_adjudicado: Math.round(t.monto_adjudicado) || null,
  monto_estimado: t.monto_estimado ? Math.round(t.monto_estimado) : null,
}));
const bidRows = [...bids.values()].map((b) => ({ ...b, monto_ofertado: Math.round(b.monto_ofertado), monto_adjudicado: Math.round(b.monto_adjudicado) }));
const nameRows = [...names.entries()].filter(([, v]) => v).map(([rut, nombre]) => ({ rut, nombre }));

console.log(`Periodo ${periodo}: ${n.toLocaleString('es-CL')} filas → ${tenderRows.length.toLocaleString('es-CL')} licitaciones, ` +
  `${bidRows.length.toLocaleString('es-CL')} ofertas (licitación × oferente), ${nameRows.length.toLocaleString('es-CL')} oferentes ` +
  `· ganadas ${bidRows.filter((b) => b.gano).length.toLocaleString('es-CL')} (${Math.round((Date.now() - t0) / 1000)} s)`);
if (dryRun) process.exit(0);

const db = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
async function upsert(table, rows, onConflict) {
  for (let i = 0; i < rows.length; i += 2000) {
    const { error } = await db.from(table).upsert(rows.slice(i, i + 2000), { onConflict });
    if (error) throw new Error(`${table} lote ${i}: ${error.message}`);
  }
  console.log(`  ${table}: ${rows.length.toLocaleString('es-CL')} filas`);
}
await upsert('hist_tenders', tenderRows, 'codigo');
await upsert('bidders', nameRows, 'rut');
await upsert('hist_bids', bidRows, 'tender_codigo,rut');
const { error } = await db.rpc('refresh_market_views');
if (error) console.error('refresh_market_views:', error.message);
console.log(`Listo (${Math.round((Date.now() - t0) / 1000)} s)`);
