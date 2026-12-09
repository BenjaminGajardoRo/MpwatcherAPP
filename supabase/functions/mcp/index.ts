// Servidor MCP de MPWatcher (Streamable HTTP, sin estado, JSON-RPC 2.0).
// Permite conectar asistentes de IA externos a los datos de una organización.
// Autenticación: "Authorization: Bearer mpw_…" (clave creada en Mi cuenta, plan Equipo).
// Solo herramientas de lectura; límite de 1.000 llamadas diarias por clave.
import { admin } from '../_shared/runtime.ts';

const PROTOCOLS = ['2025-06-18', '2025-03-26', '2024-11-05'];
const DAILY_LIMIT = 1000;

const str = (description: string) => ({ type: 'string', description });
const int = (description: string) => ({ type: 'integer', description });
const TOOLS = [
  {
    name: 'buscar_licitaciones',
    description: 'Busca licitaciones de Mercado Público (Chile) por texto y filtros.',
    inputSchema: { type: 'object', properties: {
      texto: str('Producto o servicio, ej. "aseo hospital"'), region: str('Región, ej. "Biobío"'), tipo: str('Tipo: L1, LE, LP, LQ, LR…'),
      monto_min: { type: 'number' }, monto_max: { type: 'number' }, solo_abiertas: { type: 'boolean' },
      cierra_en_dias: int('Solo las que cierran en estos días'), organismo: str('Organismo comprador'), limite: int('Máximo 25'),
    } },
  },
  { name: 'ver_licitacion', description: 'Ficha completa de una licitación por código (ítems, fechas, análisis IA).',
    inputSchema: { type: 'object', properties: { codigo: str('Ej. 1057420-34-LR26') }, required: ['codigo'] } },
  { name: 'mis_oportunidades', description: 'Licitaciones abiertas que calzan con los perfiles de búsqueda de la organización.',
    inputSchema: { type: 'object', properties: { orden: { type: 'string', enum: ['score', 'cierre', 'recientes'] }, limite: int('Máximo 25') } } },
  { name: 'licitaciones_en_seguimiento', description: 'Licitaciones que la organización sigue, con su estado.', inputSchema: { type: 'object', properties: {} } },
  { name: 'estadisticas_mercado', description: 'Estadísticas agregadas de licitaciones por texto y región.',
    inputSchema: { type: 'object', properties: { texto: str('Rubro o producto'), region: str('Región'), dias: int('Ventana en días (por defecto 90)') } } },
  { name: 'competidores', description: 'Proveedores que más ganan en un rubro (histórico de datos abiertos).',
    inputSchema: { type: 'object', properties: { rubro: str('Texto o códigos UNSPSC de 4 dígitos'), region: str('Región'), limite: int('Máximo 25') }, required: ['rubro'] } },
  { name: 'compradores_clave', description: 'Organismos que más licitan en un rubro, con competencia promedio y estacionalidad.',
    inputSchema: { type: 'object', properties: { rubro: str('Texto o códigos UNSPSC'), region: str('Región'), limite: int('Máximo 25') }, required: ['rubro'] } },
  { name: 'adjudicaciones_similares', description: 'Licitaciones parecidas ya adjudicadas, con monto y ganador (referencia de precios).',
    inputSchema: { type: 'object', properties: { texto: str('Qué se compra'), region: str('Región') }, required: ['texto'] } },
  { name: 'mis_ofertas_historicas', description: 'Ofertas presentadas por la organización, ganadas y perdidas.',
    inputSchema: { type: 'object', properties: { meses: int('Ventana en meses (por defecto 6)') } } },
  { name: 'analizar_ofertas_licitacion', description: 'Todas las ofertas de una licitación adjudicada (post mortem).',
    inputSchema: { type: 'object', properties: { codigo: str('Código de la licitación') }, required: ['codigo'] } },
];

type RpcReq = { jsonrpc: '2.0'; id?: string | number | null; method: string; params?: Record<string, unknown> };
const ok = (id: RpcReq['id'], result: unknown) => ({ jsonrpc: '2.0', id, result });
const fail = (id: RpcReq['id'], code: number, message: string) => ({ jsonrpc: '2.0', id: id ?? null, error: { code, message } });
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

async function sha256(s: string) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json(fail(null, -32600, 'Usa POST con JSON-RPC 2.0'), 405);

  const token = req.headers.get('authorization')?.match(/^Bearer\s+(mpw_[A-Za-z0-9_-]{20,})$/)?.[1];
  if (!token) return json(fail(null, -32001, 'Falta la clave API (Authorization: Bearer mpw_…)'), 401);
  const db = admin();
  const { data: auth } = await db.rpc('api_key_auth', { p_hash: await sha256(token) });
  if (!auth?.ok) return json(fail(null, -32001, auth?.error ?? 'No autorizado'), 401);

  let body: RpcReq | RpcReq[];
  try { body = await req.json(); } catch { return json(fail(null, -32700, 'JSON inválido'), 400); }
  const batch = Array.isArray(body) ? body : [body];

  const responses = [];
  for (const m of batch) {
    if (m.id === undefined) continue; // notificaciones (p. ej. notifications/initialized): sin respuesta
    switch (m.method) {
      case 'initialize': {
        const requested = String(m.params?.protocolVersion ?? '');
        responses.push(ok(m.id, {
          protocolVersion: PROTOCOLS.includes(requested) ? requested : PROTOCOLS[0],
          capabilities: { tools: { listChanged: false } },
          serverInfo: { name: 'mpwatcher', version: '1.0.0' },
          instructions: 'Datos de licitaciones de Mercado Público (Chile) y de la organización dueña de la clave. Herramientas de solo lectura. Cita siempre el código de cada licitación.',
        }));
        break;
      }
      case 'ping': responses.push(ok(m.id, {})); break;
      case 'tools/list': responses.push(ok(m.id, { tools: TOOLS })); break;
      case 'tools/call': {
        const name = String(m.params?.name ?? '');
        if (!TOOLS.some((t) => t.name === name)) { responses.push(fail(m.id, -32602, `Herramienta desconocida: ${name}`)); break; }
        const { data: used } = await db.rpc('bump_api_usage', { p_provider: `api:${auth.key_id}`, p_calls: 1 });
        if ((used as number) > DAILY_LIMIT) { responses.push(fail(m.id, -32002, `Límite diario de ${DAILY_LIMIT} llamadas alcanzado`)); break; }
        const { data, error } = await db.rpc('api_call', { p_org: auth.org_id, p_tool: name, p_args: m.params?.arguments ?? {} });
        await db.from('agent_runs').insert({ org_id: auth.org_id, kind: 'api', trigger: name, status: error ? 'error' : 'ok', error: error?.message, finished_at: new Date().toISOString() });
        responses.push(ok(m.id, error
          ? { content: [{ type: 'text', text: `Error: ${error.message}` }], isError: true }
          : { content: [{ type: 'text', text: JSON.stringify(data) }], structuredContent: Array.isArray(data) ? { items: data } : data }));
        break;
      }
      default: responses.push(fail(m.id, -32601, `Método no soportado: ${m.method}`));
    }
  }
  if (!responses.length) return new Response(null, { status: 202 });
  return json(Array.isArray(body) ? responses : responses[0]);
});
