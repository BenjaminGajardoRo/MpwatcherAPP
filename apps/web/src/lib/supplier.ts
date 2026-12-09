/**
 * Perfil de un proveedor del Estado a partir de su RUT, usando la API de Mercado Público:
 *  1. Empresas/BuscarProveedor → código de proveedor y razón social
 *  2. Órdenes de compra recientes del proveedor (la API solo filtra por día, así que se
 *     recorren días hacia atrás con un tope) → actividad económica (giro), región y
 *     categorías UNSPSC de lo que ya le vende al Estado.
 * El resultado se guarda en `supplier_lookups` para no gastar el ticket en cada consulta.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { formatRut, rutKey } from "./rut";

export type SupplierCategory = { codigo: string; nombre: string; productos: string[]; ocs: number };
export type SupplierProfile = {
  found: boolean;
  rut: string;
  razon_social?: string;
  codigo_proveedor?: string;
  actividad?: string;
  region?: string;
  comuna?: string;
  categorias: SupplierCategory[];
  ordenes: { codigo: string; nombre: string; comprador?: string }[];
  dias_revisados: number;
  productos?: string[];   // productos más vendidos (directorio)
  fuente?: "directorio" | "api";
  ocs_periodo?: number;
};

const CACHE_DAYS = 30;
const MAX_DAYS = 30;       // días hacia atrás a revisar
const TARGET_OCS = 5;      // detener al encontrar estas órdenes
const GAP_MS = 350;        // la API rechaza peticiones simultáneas

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const ddmmyyyy = (d: Date) => {
  const p = new Intl.DateTimeFormat("es-CL", { timeZone: "America/Santiago", day: "2-digit", month: "2-digit", year: "numeric" }).formatToParts(d);
  const g = (t: string) => p.find((x) => x.type === t)!.value;
  return `${g("day")}${g("month")}${g("year")}`;
};

export async function lookupSupplier(db: SupabaseClient, rutInput: string, opts?: { force?: boolean }): Promise<SupplierProfile> {
  const key = rutKey(rutInput);

  if (!opts?.force) {
    // 1) Directorio propio (datos abiertos ChileCompra): instantáneo
    const { data: dir } = await db.from("suppliers").select("*").eq("rut", key).maybeSingle();
    if (dir) {
      return {
        found: true,
        rut: formatRut(rutInput),
        razon_social: dir.nombre,
        codigo_proveedor: dir.codigo_proveedor ?? undefined,
        actividad: dir.actividad ?? undefined,
        region: dir.region ?? undefined,
        comuna: dir.comuna ?? undefined,
        categorias: (dir.rubros as { codigo: string; nombre: string; n: number }[]).map((r) => ({
          codigo: r.codigo, nombre: r.nombre, ocs: r.n, productos: [],
        })),
        ordenes: [],
        productos: dir.productos as string[],
        dias_revisados: 0,
        fuente: "directorio",
        ocs_periodo: dir.ocs,
      };
    }
    // 2) Caché de consultas anteriores a la API
    const { data: cached } = await db.from("supplier_lookups").select("data, fetched_at").eq("rut", key).maybeSingle();
    if (cached && Date.now() - new Date(cached.fetched_at).getTime() < CACHE_DAYS * 86_400_000) {
      return cached.data as SupplierProfile;
    }
  }
  // 3) API de Mercado Público (lento: recorre órdenes de compra día por día)

  const base = process.env.MP_API_BASE_URL ?? "https://api.mercadopublico.cl/servicios/v1/publico";
  const ticket = process.env.MP_API_TICKET!;
  const budget = Number(process.env.MP_DAILY_BUDGET ?? 9000);

  async function get(path: string, params: Record<string, string>) {
    const { data: used } = await db.rpc("bump_api_usage", { p_provider: "mercadopublico", p_calls: 1 });
    if ((used as number) > budget) throw new Error("Se alcanzó el límite diario de consultas a Mercado Público. Intenta mañana.");
    for (let attempt = 0; attempt < 3; attempt++) {
      await sleep(GAP_MS * (attempt + 1));
      const res = await fetch(`${base}/${path}?${new URLSearchParams({ ...params, ticket })}`, { cache: "no-store" });
      const body = await res.json().catch(() => null);
      if (body?.Codigo === 10500 || res.status >= 500) continue;
      if (!res.ok) throw new Error(`Mercado Público respondió ${res.status}`);
      return body;
    }
    throw new Error("Mercado Público no respondió. Intenta nuevamente en unos segundos.");
  }

  const result: SupplierProfile = { found: false, rut: formatRut(rutInput), categorias: [], ordenes: [], dias_revisados: 0, fuente: "api" };

  const prov = await get("Empresas/BuscarProveedor", { rutempresaproveedor: result.rut });
  const empresa = prov?.listaEmpresas?.[0];
  if (empresa) {
    result.found = true;
    result.razon_social = String(empresa.NombreEmpresa ?? "").trim();
    result.codigo_proveedor = String(empresa.CodigoEmpresa);

    // Órdenes de compra recientes del proveedor
    const codes: { codigo: string; nombre: string }[] = [];
    for (let i = 1; i <= MAX_DAYS && codes.length < TARGET_OCS; i++) {
      const day = ddmmyyyy(new Date(Date.now() - i * 86_400_000));
      const list = await get("ordenesdecompra.json", { CodigoProveedor: result.codigo_proveedor, fecha: day });
      result.dias_revisados = i;
      for (const o of list?.Listado ?? []) {
        if (codes.length < TARGET_OCS && !codes.some((c) => c.codigo === o.Codigo)) codes.push({ codigo: o.Codigo, nombre: o.Nombre });
      }
    }

    const cats = new Map<string, SupplierCategory>();
    for (const c of codes) {
      const det = (await get("ordenesdecompra.json", { codigo: c.codigo }))?.Listado?.[0];
      if (!det) continue;
      result.ordenes.push({ codigo: c.codigo, nombre: String(c.nombre ?? "").trim(), comprador: det.Comprador?.NombreOrganismo });
      const p = det.Proveedor ?? {};
      result.actividad ??= p.Actividad?.trim() || undefined;
      result.region ??= p.Region?.trim() || undefined;
      result.comuna ??= p.Comuna?.trim() || undefined;
      for (const it of det.Items?.Listado ?? []) {
        const codigo = String(it.CodigoCategoria ?? "").slice(0, 4);
        if (codigo.length !== 4) continue;
        const nombre = String(it.Categoria ?? "").split(" / ")[1]?.trim() ?? "";
        const entry = cats.get(codigo) ?? { codigo, nombre, productos: [], ocs: 0 };
        entry.ocs++;
        const prod = String(it.Producto ?? "").trim().toLowerCase();
        if (prod && !entry.productos.includes(prod)) entry.productos.push(prod);
        cats.set(codigo, entry);
      }
    }
    result.categorias = [...cats.values()].sort((a, b) => b.ocs - a.ocs);
  }

  await db.from("supplier_lookups").upsert({ rut: key, found: result.found, data: result, fetched_at: new Date().toISOString() });
  return result;
}
