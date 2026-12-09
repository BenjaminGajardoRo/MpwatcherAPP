// Construye el directorio de proveedores desde los datos abiertos de ChileCompra.
// Uso: node scripts/import-suppliers.mjs <ruta/al/AAAA-M.csv> [periodo AAAA-MM]
// Fuente: https://transparenciachc.blob.core.windows.net/oc-da/AAAA-M.zip (CSV ';', Latin-1, una fila por ítem de OC)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { createClient } = createRequire(path.join(root, 'package.json'))('@supabase/supabase-js');
const env = Object.fromEntries(fs.readFileSync(path.join(root, '.env'), 'utf8').split(/\r?\n/)
  .map((l) => l.match(/^([A-Z0-9_]+)=(.*)$/)).filter(Boolean).map((m) => [m[1], m[2].trim()]));

const [csvPath, periodoArg] = process.argv.slice(2);
if (!csvPath) { console.error('Uso: node scripts/import-suppliers.mjs <archivo.csv> [AAAA-MM]'); process.exit(1); }
const periodo = periodoArg ?? (path.basename(csvPath).match(/(\d{4})-(\d{1,2})/)?.slice(1).map((x, i) => (i ? x.padStart(2, '0') : x)).join('-') ?? null);

const normRut = (r) => { const c = String(r ?? '').replace(/[^0-9kK]/g, '').toUpperCase(); return c.length >= 8 ? `${c.slice(0, -1)}-${c.slice(-1)}` : null; };
const normName = (s) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
const clean = (v) => (v === undefined || v === 'NA' ? '' : v.trim());

// --- Parser CSV en streaming (separador ';', comillas dobles con escape "") ---
async function* rows(file) {
  const stream = fs.createReadStream(file, { encoding: 'latin1', highWaterMark: 1 << 20 });
  let field = '', row = [], inQ = false, pendingQuote = false;
  for await (const chunk of stream) {
    for (let i = 0; i < chunk.length; i++) {
      const ch = chunk[i];
      if (pendingQuote) {            // veníamos de una comilla dentro de un campo entre comillas
        pendingQuote = false;
        if (ch === '"') { field += '"'; continue; }
        inQ = false;                 // era el cierre del campo
      }
      if (inQ) {
        if (ch === '"') pendingQuote = true; else field += ch;
        continue;
      }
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
const suppliers = new Map();
let header, n = 0;
for await (const r of rows(csvPath)) {
  if (!header) { header = Object.fromEntries(r.map((h, i) => [h, i])); continue; }
  n++;
  const rut = normRut(r[header.RutSucursal]);
  const nombre = clean(r[header.NombreProveedor]) || clean(r[header.Sucursal]);
  if (!rut || !nombre) continue;

  let s = suppliers.get(rut);
  if (!s) {
    s = { rut, nombres: new Map(), actividad: '', comuna: '', region: '', codigo: '', ocs: new Set(), monto: 0, rubros: new Map(), productos: new Map() };
    suppliers.set(rut, s);
  }
  s.nombres.set(nombre, (s.nombres.get(nombre) ?? 0) + 1);
  s.actividad ||= clean(r[header.ActividadProveedor]);
  s.comuna ||= clean(r[header.ComunaProveedor]);
  s.region ||= clean(r[header.RegionProveedor]);
  s.codigo ||= clean(r[header.CodigoProveedor]);
  const oc = r[header.Codigo];
  if (!s.ocs.has(oc)) {
    s.ocs.add(oc);
    s.monto += Number(String(r[header.MontoTotalOC_PesosChilenos] ?? '0').replace(',', '.')) || 0;
  }
  const cat = clean(r[header.codigoCategoria]).slice(0, 4);
  if (/^\d{4}$/.test(cat)) {
    const rb = s.rubros.get(cat) ?? { codigo: cat, nombre: clean(r[header.RubroN2]), n: 0 };
    rb.n++;
    s.rubros.set(cat, rb);
  }
  const prod = clean(r[header.NombreroductoGenerico]).toLowerCase();
  if (prod) s.productos.set(prod, (s.productos.get(prod) ?? 0) + 1);
  if (n % 500_000 === 0) console.log(`  ${n.toLocaleString('es-CL')} filas · ${suppliers.size.toLocaleString('es-CL')} proveedores · ${Math.round((Date.now() - t0) / 1000)} s`);
}
console.log(`Leídas ${n.toLocaleString('es-CL')} filas → ${suppliers.size.toLocaleString('es-CL')} proveedores (${Math.round((Date.now() - t0) / 1000)} s)`);

const top = (m, k) => [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, k).map(([x]) => x);
const records = [...suppliers.values()].map((s) => {
  const nombre = top(s.nombres, 1)[0];
  return {
    rut: s.rut, nombre, nombre_busqueda: normName(nombre),
    actividad: s.actividad || null, comuna: s.comuna || null, region: s.region || null, codigo_proveedor: s.codigo || null,
    ocs: s.ocs.size, monto_clp: Math.round(s.monto),
    rubros: [...s.rubros.values()].sort((a, b) => b.n - a.n).slice(0, 6),
    productos: top(s.productos, 10),
    periodo, updated_at: new Date().toISOString(),
  };
});

const db = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
const BATCH = 1000;
for (let i = 0; i < records.length; i += BATCH) {
  const { error } = await db.from('suppliers').upsert(records.slice(i, i + BATCH), { onConflict: 'rut' });
  if (error) throw new Error(`lote ${i}: ${error.message}`);
  if ((i / BATCH) % 10 === 0) console.log(`  subidos ${Math.min(i + BATCH, records.length).toLocaleString('es-CL')} / ${records.length.toLocaleString('es-CL')}`);
}
console.log(`Listo: ${records.length.toLocaleString('es-CL')} proveedores en Supabase (${Math.round((Date.now() - t0) / 1000)} s)`);
