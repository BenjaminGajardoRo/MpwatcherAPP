import Link from "next/link";
import type { Metadata } from "next";
import { Crosshair, Eye, Lock, Search, Swords } from "lucide-react";
import { formatCLP, formatDate } from "@/lib/format";

// Los datos abiertos traen algunas fechas futuras por error: no se muestran
const pastDate = (d: string | null) => (d && new Date(d) <= new Date() ? formatDate(d) : null);
import { getSession } from "@/lib/supabase/server";
import { CompetitorSearch, TrackButton } from "./controls";

export const metadata: Metadata = { title: "Competencia" };

type Key = { rut: string; nombre: string; ofertas: number; ganadas: number; tasa_pct: number | null; monto_ganado: number | null; ultima: string | null; compitio_contigo: number; te_gano: number; rastreado: boolean };
type Tracked = { rut: string; nombre: string; adjudicaciones_30d: number; monto_30d: number | null; ganadas_historico: number };

export default async function CompetitionPage() {
  const { supabase, plan } = await getSession();
  if (plan !== "team") {
    return (
      <>
        <h1 className="font-display text-2xl font-bold text-primary-950 md:text-3xl">Competencia</h1>
        <section className="card mt-8 max-w-xl p-6">
          <p className="flex items-center gap-2 font-semibold text-neutral-900"><Lock className="size-4 text-primary-700" aria-hidden /> Disponible en el plan Pro</p>
          <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-neutral-700">
            <li>Quiénes son tus competidores clave en tus rubros y regiones.</li>
            <li>Rastrea hasta 30 empresas y recibe un aviso cuando ganan una licitación.</li>
            <li>Ficha de cada competidor: qué gana, a quién le vende y cómo te ha ido contra él.</li>
          </ul>
          <Link href="/cuenta/plan?contratar=team" className="btn-primary mt-5">Ver plan Pro</Link>
        </section>
      </>
    );
  }

  const [{ data: k }, { data: t }] = await Promise.all([supabase.rpc("key_competitors", { p_limit: 15 }), supabase.rpc("my_tracked_competitors")]);
  const key = (k ?? {}) as { competidores?: Key[]; rubros?: string[]; cobertura?: { desde?: string; hasta?: string }; error?: string };
  const tracked = (t ?? []) as Tracked[];

  return (
    <>
      <h1 className="font-display text-2xl font-bold text-primary-950 md:text-3xl">Competencia</h1>
      <p className="mt-1 text-sm text-muted">
        Quiénes compiten contigo y qué están ganando. Histórico de ChileCompra{key.cobertura?.desde ? ` (${key.cobertura.desde} a ${key.cobertura.hasta})` : ""} y adjudicaciones recientes de Mercado Público.
      </p>

      <section className="card mt-6 p-5 md:p-6" aria-labelledby="rastreados">
        <h2 id="rastreados" className="flex items-center gap-2 font-semibold text-neutral-900"><Eye className="size-4 text-primary-700" aria-hidden /> Competidores que rastreas ({tracked.length}/30)</h2>
        <p className="mt-1 text-xs text-muted">Te avisamos en Novedades cuando uno de ellos gana una licitación.</p>
        {tracked.length ? (
          <ul className="mt-4 divide-y divide-border text-sm">
            {tracked.map((c) => (
              <li key={c.rut} className="flex items-center justify-between gap-3 py-2.5">
                <span className="min-w-0">
                  <Link href={`/competencia/${encodeURIComponent(c.rut)}`} className="font-medium text-primary-700 hover:underline">{c.nombre}</Link>
                  <span className="tabular block text-xs text-muted">
                    Últimos 30 días: {c.adjudicaciones_30d} adjudicaciones{c.monto_30d ? ` · ${formatCLP(c.monto_30d)}` : ""} · {c.ganadas_historico} ganadas en el histórico
                  </span>
                </span>
                <TrackButton rut={c.rut} nombre={c.nombre} tracked />
              </li>
            ))}
          </ul>
        ) : <p className="mt-4 text-sm text-neutral-700">Aún no rastreas a nadie. Elige entre tus competidores clave o busca una empresa.</p>}
      </section>

      <section className="card mt-6 p-5 md:p-6" aria-labelledby="buscar">
        <h2 id="buscar" className="flex items-center gap-2 font-semibold text-neutral-900"><Search className="size-4 text-primary-700" aria-hidden /> Buscar una empresa</h2>
        <div className="mt-3"><CompetitorSearch trackedRuts={tracked.map((c) => c.rut)} /></div>
      </section>

      <section className="card mt-6 p-5 md:p-6" aria-labelledby="clave">
        <h2 id="clave" className="flex items-center gap-2 font-semibold text-neutral-900"><Crosshair className="size-4 text-primary-700" aria-hidden /> Tus competidores clave</h2>
        <p className="mt-1 text-xs text-muted">
          Empresas que más ganan en los rubros y regiones de tus perfiles, y las que han ofertado contra ti. Solo empresas: las personas naturales no se muestran.
        </p>
        {key.error ? <p className="mt-4 text-sm text-neutral-700">{key.error}</p> : key.competidores?.length ? (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="text-xs text-muted">
                <tr><th className="py-2 pr-3 font-medium">Empresa</th><th className="px-3 py-2 text-right font-medium">Ganadas</th><th className="px-3 py-2 text-right font-medium">Monto ganado</th><th className="px-3 py-2 font-medium">Contra ti</th><th className="py-2 pl-3" /></tr>
              </thead>
              <tbody className="divide-y divide-border">
                {key.competidores.map((c) => (
                  <tr key={c.rut} className="align-top">
                    <td className="py-2.5 pr-3">
                      <Link href={`/competencia/${encodeURIComponent(c.rut)}`} className="font-medium text-primary-700 hover:underline">{c.nombre}</Link>
                      <p className="text-xs text-muted">{c.rut}{pastDate(c.ultima) ? ` · última: ${pastDate(c.ultima)}` : ""}</p>
                    </td>
                    <td className="tabular px-3 py-2.5 text-right">{c.ganadas}/{c.ofertas}{c.tasa_pct != null ? <span className="block text-xs text-muted">{c.tasa_pct}%</span> : null}</td>
                    <td className="tabular px-3 py-2.5 text-right">{c.monto_ganado ? formatCLP(c.monto_ganado) : "—"}</td>
                    <td className="px-3 py-2.5 text-xs text-neutral-700">
                      {c.compitio_contigo ? <span className="inline-flex items-center gap-1"><Swords className="size-3.5" aria-hidden /> {c.compitio_contigo} veces{c.te_gano ? `, te ganó ${c.te_gano}` : ""}</span> : "—"}
                    </td>
                    <td className="py-2.5 pl-3 text-right"><TrackButton rut={c.rut} nombre={c.nombre} tracked={c.rastreado} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="mt-4 text-sm text-neutral-700">
            Para encontrarlos necesitamos tus rubros: crea o completa un <Link href="/perfiles" className="text-primary-700 underline underline-offset-2">perfil de búsqueda</Link>.
            Si registras el RUT de tu empresa, también verás quiénes ofertaron contra ti.
          </p>
        )}
      </section>
    </>
  );
}
