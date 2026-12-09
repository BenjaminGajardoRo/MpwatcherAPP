import Link from "next/link";
import type { Metadata } from "next";
import { Search } from "lucide-react";
import { TenderCard, type TenderCardData } from "@/components/tender-card";
import { createClient } from "@/lib/supabase/server";
import { REGIONES, shortRegion, TIPOS } from "@/lib/format";

export const metadata: Metadata = { title: "Explorar licitaciones" };

const PAGE = 20;

export default async function ExplorePage({ searchParams }: { searchParams: Promise<{ q?: string; region?: string; tipo?: string; p?: string }> }) {
  const { q = "", region = "", tipo = "", p = "1" } = await searchParams;
  const page = Math.max(1, Number(p) || 1);
  const supabase = await createClient();

  let query = supabase
    .from("tenders")
    .select("codigo, nombre, organismo_nombre, region, tipo, monto_estimado, moneda, fecha_cierre, tender_ai(summary, rubro, apta_pyme)", { count: "exact" })
    .eq("estado", 5)
    .gt("fecha_cierre", new Date().toISOString())
    .not("detail_fetched_at", "is", null);
  if (q.trim()) query = query.textSearch("search_tsv", q.trim(), { type: "websearch", config: "spanish" });
  if (region) query = query.eq("region", region);
  if (tipo) query = query.eq("tipo", tipo);
  const { data, count } = await query.order("fecha_publicacion", { ascending: false }).range((page - 1) * PAGE, page * PAGE - 1);

  const pages = Math.ceil((count ?? 0) / PAGE);
  const link = (n: number) => `/explorar?${new URLSearchParams({ ...(q && { q }), ...(region && { region }), ...(tipo && { tipo }), p: String(n) })}`;

  return (
    <>
      <h1 className="font-display text-2xl font-bold text-primary-950 md:text-3xl">Explorar licitaciones</h1>
      <p className="mt-1 text-sm text-muted">Todas las licitaciones abiertas en Mercado Público, con resumen de IA.</p>

      <form className="card mt-6 grid gap-3 p-4 md:grid-cols-[1fr_200px_160px_auto]" role="search">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" aria-hidden />
          <label htmlFor="q" className="sr-only">Buscar</label>
          <input id="q" name="q" defaultValue={q} className="input pl-9" placeholder="Ej: resmas papel, aseo hospital, -arriendo" />
        </div>
        <label className="sr-only" htmlFor="region">Región</label>
        <select id="region" name="region" defaultValue={region} className="input">
          <option value="">Todas las regiones</option>
          {REGIONES.map((r) => <option key={r} value={r}>{shortRegion(r)}</option>)}
        </select>
        <label className="sr-only" htmlFor="tipo">Tipo</label>
        <select id="tipo" name="tipo" defaultValue={tipo} className="input">
          <option value="">Todos los tipos</option>
          {Object.keys(TIPOS).map((t) => <option key={t} value={t}>{t}</option>)}
        </select>
        <button className="btn-primary">Buscar</button>
      </form>

      <p className="tabular mt-6 text-sm text-muted">{(count ?? 0).toLocaleString("es-CL")} resultados</p>
      <div className="mt-3 space-y-4">
        {data?.map((t) => <TenderCard key={t.codigo} t={t as unknown as TenderCardData} />)}
        {!data?.length && <div className="card p-10 text-center text-sm text-muted">No encontramos licitaciones abiertas con esos criterios.</div>}
      </div>

      {pages > 1 && (
        <nav className="mt-8 flex items-center justify-between text-sm" aria-label="Paginación">
          {page > 1 ? <Link className="btn-secondary" href={link(page - 1)}>Anterior</Link> : <span />}
          <span className="tabular text-muted">Página {page} de {pages}</span>
          {page < pages ? <Link className="btn-secondary" href={link(page + 1)}>Siguiente</Link> : <span />}
        </nav>
      )}
    </>
  );
}
