import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { formatCLP, formatDate } from "@/lib/format";

// Los datos abiertos traen algunas fechas futuras por error: no se muestran
const pastDate = (d: string | null) => (d && new Date(d) <= new Date() ? formatDate(d) : null);
import { getSession } from "@/lib/supabase/server";
import { TrackButton } from "../controls";

export const metadata: Metadata = { title: "Ficha de competidor" };

type Detail = {
  error?: string; rut: string; nombre: string; rastreado: boolean;
  resumen: { ofertas: number; ganadas: number; tasa_pct: number | null; monto_ganado: number | null };
  rubros: { codigo: string; nombre: string; ofertas: number; ganadas: number }[];
  compradores: { organismo: string; ganadas: number; monto: number | null }[];
  ultimas: { codigo: string; nombre: string; organismo: string; fecha_adjudicacion: string | null; gano: boolean; monto_ofertado: number | null; monto_adjudicado: number | null; numero_oferentes: number | null }[];
  adjudicaciones_recientes: { codigo: string; nombre: string; organismo: string; region: string | null; monto: number | null; visto: string }[];
  cara_a_cara: { licitaciones: number; ganaste: number; gano_el: number } | null;
  cobertura?: { desde?: string; hasta?: string };
};

export default async function CompetitorPage({ params }: { params: Promise<{ rut: string }> }) {
  const { rut } = await params;
  const { supabase, plan } = await getSession();
  const back = <Link href="/competencia" className="inline-flex items-center gap-1 text-sm text-primary-700 hover:underline"><ArrowLeft className="size-4" aria-hidden /> Competencia</Link>;
  if (plan !== "team") return <>{back}<p className="mt-6 text-sm text-neutral-700">La ficha de competidores está en el plan Pro.</p></>;
  const { data } = await supabase.rpc("competitor_detail", { p_rut: decodeURIComponent(rut) });
  const d = data as Detail | null;
  if (!d) notFound();
  if (d.error) return <>{back}<p className="mt-6 text-sm text-neutral-700">{d.error}</p></>;

  return (
    <>
      {back}
      <div className="mt-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-primary-950 md:text-3xl">{d.nombre}</h1>
          <p className="tabular mt-1 text-sm text-muted">RUT {d.rut}</p>
        </div>
        <TrackButton rut={d.rut} nombre={d.nombre} tracked={d.rastreado} />
      </div>

      <dl className="mt-6 grid grid-cols-2 gap-3 md:grid-cols-4">
        {[
          ["Ofertas", d.resumen.ofertas],
          ["Ganadas", d.resumen.ganadas],
          ["Tasa de adjudicación", d.resumen.tasa_pct != null ? `${d.resumen.tasa_pct}%` : "—"],
          ["Monto ganado", d.resumen.monto_ganado ? formatCLP(d.resumen.monto_ganado) : "—"],
        ].map(([k, v]) => (
          <div key={k as string} className="card p-3">
            <dt className="text-xs text-muted">{k}</dt>
            <dd className="tabular mt-1 font-display text-xl font-bold text-primary-900">{v}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-2 text-xs text-muted">Histórico de ChileCompra{d.cobertura?.desde ? ` (${d.cobertura.desde} a ${d.cobertura.hasta})` : ""}, con ~1 mes de desfase.</p>

      {d.cara_a_cara && d.cara_a_cara.licitaciones > 0 && (
        <section className="card mt-6 p-5">
          <h2 className="font-semibold text-neutral-900">Cara a cara</h2>
          <p className="mt-2 text-sm text-neutral-700">
            Ofertaron en las mismas {d.cara_a_cara.licitaciones} licitaciones: tú ganaste {d.cara_a_cara.ganaste} y esta empresa {d.cara_a_cara.gano_el}.
          </p>
        </section>
      )}

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <section className="card p-5">
          <h2 className="font-semibold text-neutral-900">Dónde compite</h2>
          {d.rubros.length ? (
            <ul className="mt-3 space-y-2 text-sm">
              {d.rubros.map((r) => <li key={r.codigo} className="flex justify-between gap-3"><span>{r.nombre}</span><span className="tabular shrink-0 text-neutral-700">{r.ganadas}/{r.ofertas}</span></li>)}
            </ul>
          ) : <p className="mt-3 text-sm text-muted">Sin datos en el histórico.</p>}
        </section>
        <section className="card p-5">
          <h2 className="font-semibold text-neutral-900">A quién le vende</h2>
          {d.compradores.length ? (
            <ul className="mt-3 space-y-2 text-sm">
              {d.compradores.map((c) => <li key={c.organismo} className="flex justify-between gap-3"><span>{c.organismo}</span><span className="tabular shrink-0 text-neutral-700">{c.ganadas} · {c.monto ? formatCLP(c.monto) : "—"}</span></li>)}
            </ul>
          ) : <p className="mt-3 text-sm text-muted">Sin adjudicaciones en el histórico.</p>}
        </section>
      </div>

      {d.adjudicaciones_recientes.length > 0 && (
        <section className="card mt-6 p-5">
          <h2 className="font-semibold text-neutral-900">Adjudicaciones recientes</h2>
          <ul className="mt-3 divide-y divide-border text-sm">
            {d.adjudicaciones_recientes.map((a) => (
              <li key={a.codigo} className="py-2.5">
                <Link href={`/oportunidades/${encodeURIComponent(a.codigo)}`} className="font-medium text-primary-700 hover:underline">{a.nombre}</Link>
                <p className="tabular text-xs text-muted">{a.codigo} · {a.organismo}{a.monto ? ` · ${formatCLP(a.monto)}` : ""} · conocida el {formatDate(a.visto)}</p>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="card mt-6 p-5">
        <h2 className="font-semibold text-neutral-900">Últimas ofertas</h2>
        {d.ultimas.length ? (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="text-xs text-muted"><tr><th className="py-2 pr-3 font-medium">Licitación</th><th className="px-3 py-2 font-medium">Resultado</th><th className="py-2 pl-3 text-right font-medium">Su oferta</th></tr></thead>
              <tbody className="divide-y divide-border">
                {d.ultimas.map((u) => (
                  <tr key={u.codigo} className="align-top">
                    <td className="py-2.5 pr-3">
                      <Link href={`/analitica/${encodeURIComponent(u.codigo)}`} className="font-medium text-primary-700 hover:underline">{u.nombre}</Link>
                      <p className="text-xs text-muted">{u.codigo} · {u.organismo}{pastDate(u.fecha_adjudicacion) ? ` · ${pastDate(u.fecha_adjudicacion)}` : ""}{u.numero_oferentes ? ` · ${u.numero_oferentes} oferentes` : ""}</p>
                    </td>
                    <td className="px-3 py-2.5">{u.gano ? <span className="badge bg-success-50 text-success">Ganó</span> : <span className="badge bg-neutral-100 text-neutral-700">No ganó</span>}</td>
                    <td className="tabular py-2.5 pl-3 text-right">{u.monto_ofertado ? formatCLP(u.monto_ofertado) : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <p className="mt-3 text-sm text-muted">Sin ofertas en el histórico.</p>}
      </section>
    </>
  );
}
