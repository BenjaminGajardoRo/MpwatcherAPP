import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AlertTriangle, ArrowLeft, Building2, CalendarClock, ExternalLink, ListChecks, MapPin, Sparkles } from "lucide-react";
import { createClient, getSession } from "@/lib/supabase/server";
import { BasesPanel } from "./bases-panel";
import { closingIn, fichaUrl, formatCLP, formatDateTime, formatMpLocal, shortRegion, TIPOS } from "@/lib/format";

type Summary = { resumen?: string; requisitos_clave?: string[]; alertas?: string[]; palabras_clave?: string[]; complejidad?: string };

export async function generateMetadata({ params }: { params: Promise<{ codigo: string }> }): Promise<Metadata> {
  return { title: decodeURIComponent((await params).codigo) };
}

export default async function TenderPage({ params }: { params: Promise<{ codigo: string }> }) {
  const codigo = decodeURIComponent((await params).codigo);
  const supabase = await createClient();
  const [, { data: t }, { data: match }, { data: checklist }, { data: basesQuota }] = await Promise.all([
    getSession(),
    supabase
      .from("tenders")
      .select("*, tender_items(correlativo, nombre_producto, descripcion, cantidad, unidad, unspsc, categoria), tender_ai(summary, rubro, apta_pyme, complejidad, model)")
      .eq("codigo", codigo)
      .maybeSingle(),
    supabase.from("matches").select("id, score, score_detail, status, watch_profiles(name)").eq("tender_codigo", codigo).order("score", { ascending: false }).limit(1).maybeSingle(),
    supabase.from("tender_checklists").select("data, progress, files, created_at").eq("tender_codigo", codigo).maybeSingle(),
    supabase.rpc("quota_status", { p_metric: "bases_analysis" }),
  ]);
  if (!t) notFound();

  if (match?.status === "new") await supabase.rpc("mark_tender_seen", { p_codigo: codigo });

  const ai = t.tender_ai as { summary: Summary; rubro: string | null; apta_pyme: boolean | null; complejidad: string | null } | null;
  const items = ((t.tender_items ?? []) as { correlativo: number; nombre_producto: string; descripcion: string; cantidad: number; unidad: string; unspsc: string; categoria: string }[])
    .sort((a, b) => a.correlativo - b.correlativo);
  const close = closingIn(t.fecha_cierre);
  const fechas = (t.raw?.Fechas ?? {}) as Record<string, string | null>;

  return (
    <>
      <Link href="/panel" className="inline-flex items-center gap-1 text-sm text-primary-700 hover:underline">
        <ArrowLeft className="size-4" aria-hidden /> Volver al panel
      </Link>

      <header className="mt-4">
        <p className="tabular text-sm text-muted">{t.codigo} · {t.estado_nombre ?? "Publicada"}</p>
        <h1 className="mt-1 font-display text-2xl font-bold leading-tight text-primary-950 md:text-3xl">{t.nombre}</h1>
        <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-sm text-neutral-700">
          <span className="flex items-center gap-1.5"><Building2 className="size-4 text-muted" aria-hidden />{t.organismo_nombre}</span>
          <span className="flex items-center gap-1.5"><MapPin className="size-4 text-muted" aria-hidden />{shortRegion(t.region)}{t.comuna ? `, ${t.comuna}` : ""}</span>
        </div>
        <div className="mt-5 flex flex-wrap gap-3">
          <a href={fichaUrl(t.codigo)} target="_blank" rel="noopener noreferrer" className="btn-primary">
            Ver ficha oficial en Mercado Público <ExternalLink className="size-4" aria-hidden />
          </a>
        </div>
      </header>

      <div className="mt-8 grid gap-6 lg:grid-cols-[1fr_300px]">
        <div className="space-y-6">
          {ai ? (
            <section className="card border-primary-100 bg-primary-50/50 p-5 md:p-6" aria-labelledby="ia">
              <h2 id="ia" className="flex items-center gap-2 font-semibold text-primary-900"><Sparkles className="size-4" aria-hidden /> Resumen con IA</h2>
              <p className="mt-3 text-neutral-900">{ai.summary.resumen}</p>
              <div className="mt-4 flex flex-wrap gap-2">
                {ai.rubro && <span className="badge bg-surface text-neutral-700 ring-1 ring-border">{ai.rubro}</span>}
                {ai.apta_pyme !== null && (
                  <span className={`badge ${ai.apta_pyme ? "bg-success-50 text-success" : "bg-neutral-100 text-neutral-700"}`}>
                    {ai.apta_pyme ? "Apta para pyme" : "Exigente para una pyme"}
                  </span>
                )}
                {ai.complejidad && <span className="badge bg-surface text-neutral-700 ring-1 ring-border">Complejidad {ai.complejidad}</span>}
              </div>
              {!!ai.summary.requisitos_clave?.length && (
                <div className="mt-5">
                  <h3 className="flex items-center gap-2 text-sm font-semibold text-neutral-900"><ListChecks className="size-4" aria-hidden /> Requisitos destacados</h3>
                  <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-neutral-700">{ai.summary.requisitos_clave.map((r) => <li key={r}>{r}</li>)}</ul>
                </div>
              )}
              {!!ai.summary.alertas?.length && (
                <div className="mt-4">
                  <h3 className="flex items-center gap-2 text-sm font-semibold text-warning"><AlertTriangle className="size-4" aria-hidden /> Puntos a revisar</h3>
                  <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-neutral-700">{ai.summary.alertas.map((r) => <li key={r}>{r}</li>)}</ul>
                </div>
              )}
              <p className="mt-5 text-xs text-muted">Generado automáticamente. Verifica siempre las bases oficiales antes de postular.</p>
            </section>
          ) : (
            <section className="card p-5 text-sm text-muted">El análisis con IA de esta licitación está en proceso.</section>
          )}

          <BasesPanel
            codigo={t.codigo}
            fichaUrl={fichaUrl(t.codigo)}
            checklist={checklist as never}
            quota={(basesQuota as { used: number; limit: number }) ?? { used: 0, limit: 0 }}
          />

          <section className="card p-5 md:p-6" aria-labelledby="desc">
            <h2 id="desc" className="font-semibold text-neutral-900">Descripción del comprador</h2>
            <p className="mt-3 whitespace-pre-line text-sm text-neutral-700">{t.descripcion ?? "Sin descripción."}</p>
          </section>

          <section className="card overflow-hidden" aria-labelledby="items">
            <h2 id="items" className="p-5 pb-3 font-semibold text-neutral-900 md:px-6">Productos y servicios solicitados ({items.length})</h2>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-neutral-50 text-xs text-muted">
                  <tr><th className="px-5 py-2 font-medium md:px-6">#</th><th className="px-3 py-2 font-medium">Detalle</th><th className="px-3 py-2 text-right font-medium">Cantidad</th></tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {items.map((i) => (
                    <tr key={i.correlativo} className="align-top">
                      <td className="tabular px-5 py-3 text-muted md:px-6">{i.correlativo}</td>
                      <td className="px-3 py-3">
                        <p className="font-medium text-neutral-900">{i.nombre_producto}</p>
                        <p className="text-neutral-700">{i.descripcion}</p>
                        <p className="mt-1 text-xs text-muted">UNSPSC {i.unspsc}</p>
                      </td>
                      <td className="tabular whitespace-nowrap px-3 py-3 text-right">{Number(i.cantidad).toLocaleString("es-CL")} {i.unidad}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>

        <aside className="space-y-4">
          <div className="card p-5">
            <p className={`flex items-center gap-2 text-sm font-semibold ${close.urgent ? "text-danger" : "text-warning"}`}>
              <CalendarClock className="size-4" aria-hidden /> {close.label}
            </p>
            <dl className="mt-4 space-y-3 text-sm">
              <div><dt className="text-xs text-muted">Cierre de ofertas</dt><dd className="tabular font-medium">{formatDateTime(t.fecha_cierre)}</dd></div>
              <div><dt className="text-xs text-muted">Publicación</dt><dd className="tabular">{formatDateTime(t.fecha_publicacion)}</dd></div>
              {fechas.FechaFinal && <div><dt className="text-xs text-muted">Fin de preguntas</dt><dd className="tabular">{formatMpLocal(fechas.FechaFinal)}</dd></div>}
              <div><dt className="text-xs text-muted">Adjudicación estimada</dt><dd className="tabular">{formatDateTime(t.fecha_adjudicacion)}</dd></div>
            </dl>
          </div>
          <div className="card p-5">
            <dl className="space-y-3 text-sm">
              <div><dt className="text-xs text-muted">Tipo</dt><dd><span className="font-medium">{t.tipo}</span> · {TIPOS[t.tipo ?? ""] ?? "—"}</dd></div>
              <div><dt className="text-xs text-muted">Monto estimado</dt><dd className="tabular font-medium">{formatCLP(t.monto_estimado, t.moneda ?? "CLP")}</dd></div>
              <div><dt className="text-xs text-muted">Unidad de compra</dt><dd>{t.unidad_nombre ?? "—"}</dd></div>
            </dl>
          </div>
          {match && (
            <div className="card p-5 text-sm">
              <p className="text-xs text-muted">Coincide con tu perfil</p>
              <p className="font-medium">{(match.watch_profiles as unknown as { name: string })?.name}</p>
              <p className="tabular mt-2 font-display text-2xl font-bold text-primary-800">{Math.round(Math.min(1, match.score) * 100)}%</p>
            </div>
          )}
        </aside>
      </div>
    </>
  );
}
