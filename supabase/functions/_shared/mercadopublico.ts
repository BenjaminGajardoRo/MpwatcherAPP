// Cliente de la API de Mercado Público con control de presupuesto diario
// y manejo del error 10500 (peticiones simultáneas).
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2.58.0';
import { env, sleep } from './runtime.ts';

export class BudgetExceeded extends Error {}

export type MpListItem = { CodigoExterno: string; Nombre: string; CodigoEstado: number; FechaCierre: string | null };
// deno-lint-ignore no-explicit-any
export type MpDetail = Record<string, any> & { CodigoExterno: string };

export class MercadoPublico {
  private base = env('MP_API_BASE_URL', 'https://api.mercadopublico.cl/servicios/v1/publico');
  private ticket = env('MP_API_TICKET');
  private budget = Number(env('MP_DAILY_BUDGET', '9000'));

  constructor(private db: SupabaseClient) {}

  private async get(path: string, params: Record<string, string>) {
    const { data: used, error } = await this.db.rpc('bump_api_usage', { p_provider: 'mercadopublico', p_calls: 1 });
    if (error) throw new Error(`bump_api_usage: ${error.message}`);
    if ((used as number) > this.budget) throw new BudgetExceeded(`Presupuesto diario agotado (${used}/${this.budget})`);

    const qs = new URLSearchParams({ ...params, ticket: this.ticket });
    for (let attempt = 0; attempt < 3; attempt++) {
      const res = await fetch(`${this.base}/${path}?${qs}`, { headers: { Accept: 'application/json' } });
      const body = await res.json().catch(() => null);
      // La API responde 500 con Codigo 10500 cuando detecta concurrencia
      if (body?.Codigo === 10500 || res.status === 429 || res.status >= 500) {
        await sleep(1500 * (attempt + 1));
        continue;
      }
      if (!res.ok) throw new Error(`MP ${path} ${res.status}: ${JSON.stringify(body).slice(0, 200)}`);
      return body;
    }
    throw new Error(`MP ${path}: reintentos agotados`);
  }

  /** Listado liviano. `fecha` en formato ddmmaaaa. */
  async list(opts: { estado?: string; fecha?: string }): Promise<MpListItem[]> {
    const params: Record<string, string> = {};
    if (opts.estado) params.estado = opts.estado;
    if (opts.fecha) params.fecha = opts.fecha;
    const body = await this.get('licitaciones.json', params);
    return body?.Listado ?? [];
  }

  async detail(codigo: string): Promise<MpDetail | null> {
    const body = await this.get('licitaciones.json', { codigo });
    return body?.Listado?.[0] ?? null;
  }
}

/** Fecha de hoy en Chile como ddmmaaaa */
export function todayCL(): string {
  const parts = new Intl.DateTimeFormat('es-CL', { timeZone: 'America/Santiago', day: '2-digit', month: '2-digit', year: 'numeric' })
    .formatToParts(new Date());
  const get = (t: string) => parts.find((p) => p.type === t)!.value;
  return `${get('day')}${get('month')}${get('year')}`;
}
