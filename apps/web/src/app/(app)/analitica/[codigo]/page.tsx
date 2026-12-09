import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ArrowLeft, Lock, Trophy } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { formatCLP, formatDate } from "@/lib/format";

export const metadata: Metadata = { title: "Análisis de ofertas" };

type Bids = {
  error?: string;
  licitacion?: { codigo: string; nombre: string; organismo: string; region: string; tipo: string; estado: string; fecha_adjudicacion: string | null; oferentes: number | null; monto_estimado: number | null; monto_adjudicado: number | null };
  ofertas?: { oferente: string; monto_ofertado: number | null; gano: boolean; monto_adjudicado: number | null; es_mi_empresa: boolean }[];
  nota?: string;
};

/** Post mortem: todas las ofertas de una licitación adjudicada. */
export default async function BidsPage({ params }: { params: Promise<{ codigo: string }> }) {
  const codigo = decodeURIComponent((await params).codigo);
  const db = await createClient();
  const [{ data }, { data: access }] = await Promise.all([db.rpc("tool_tender_bids", { p_codigo: codigo }), db.rpc("market_access")]);
  const r = (data ?? {}) as Bids;
  if (r.error || !r.licitacion) notFound();
  const full = (access as { full: boolean } | null)?.full ?? false;
  const t = r.licitacion;
  const offers = r.ofertas ?? [];
  const winner = offers.find((o) => o.gano);
  const mine = offers.find((o) => o.es_mi_empresa);
  const minOffer = Math.min(...offers.map((o) => o.monto_ofertado ?? Infinity));
  const maxOffer = Math.max(...offers.map((o) => o.monto_ofertado ?? 0), 1);
  const diff = mine && winner && !mine.gano && winner.monto_ofertado && mine.monto_ofertado
    ? Math.round(((mine.monto_ofertado - winner.monto_ofertado) / winner.monto_ofertado) * 1000) / 10 : null;
  const visible = full ? offers : offers.filter((o) => o.gano || o.es_mi_empresa);

  return (
    <>
      <Link href="/analitica" className="inline-flex items-center gap-1 text-sm text-primary-700 hover:underline"><ArrowLeft className="size-4" aria-hidden /> Volver a Analítica</Link>
      <p className="tabular mt-4 text-sm text-muted">{t.codigo} · {t.estado} · adjudicada el {formatDate(t.fecha_adjudicacion)}</p>
      <h1 className="mt-1 font-display text-2xl font-bold text-primary-950">{t.nombre}</h1>
      <p className="mt-1 text-sm text-neutral-700">{t.organismo} · {t.oferentes ?? offers.length} oferentes · monto adjudicado {formatCLP(t.monto_adjudicado)}</p>

      {mine && (
        <div className={`mt-6 rounded-md p-4 text-sm ${mine.gano ? "bg-success-50 text-success" : "bg-warning-50 text-neutral-800"}`}>
          {mine.gano ? (
            <p className="flex items-center gap-2 font-semibold"><Trophy className="size-4" aria-hidden /> Tu empresa se adjudicó esta licitación.</p>
          ) : (
            <p>
              Tu oferta fue de <strong>{formatCLP(mine.monto_ofertado)}</strong>
              {winner && <> y ganó <strong>{winner.oferente}</strong> con {formatCLP(winner.monto_ofertado)}</>}
              {diff != null && <> — ofertaste un <strong>{diff > 0 ? `${diff}% más caro` : `${Math.abs(diff)}% más barato`}</strong> que el ganador</>}.
              {diff != null && diff <= 0 && " Como tu precio era menor, la diferencia probablemente estuvo en los criterios técnicos o administrativos."}
            </p>
          )}
        </div>
      )}

      <section className="card mt-6 overflow-hidden">
        <h2 className="p-5 pb-3 font-semibold text-neutral-900">Ofertas ({offers.length})</h2>
        <ul className="divide-y divide-border">
          {visible.map((o, i) => (
            <li key={i} className={`px-5 py-3 text-sm ${o.es_mi_empresa ? "bg-primary-50" : ""}`}>
              <div className="flex justify-between gap-3">
                <span className="font-medium text-neutral-900">
                  {o.oferente} {o.gano && <span className="badge ml-1 bg-success-50 text-success">Adjudicada</span>}
                  {o.monto_ofertado === minOffer && <span className="badge ml-1 bg-neutral-100 text-neutral-700">Menor precio</span>}
                </span>
                <span className="tabular shrink-0">{formatCLP(o.monto_ofertado)}</span>
              </div>
              <div className="mt-1.5 h-1.5 rounded-full bg-neutral-100">
                <div className={`h-1.5 rounded-full ${o.gano ? "bg-success" : o.es_mi_empresa ? "bg-primary-600" : "bg-neutral-400"}`} style={{ width: `${Math.max(2, ((o.monto_ofertado ?? 0) / maxOffer) * 100)}%` }} />
              </div>
            </li>
          ))}
        </ul>
        {!full && offers.length > visible.length && (
          <p className="flex items-center gap-2 border-t border-border px-5 py-3 text-sm text-primary-800"><Lock className="size-4" aria-hidden /> {offers.length - visible.length} ofertas más disponibles en el plan Pro.</p>
        )}
      </section>
      <p className="mt-4 text-xs text-muted">{r.nota} Las personas naturales se muestran anonimizadas.</p>
    </>
  );
}
