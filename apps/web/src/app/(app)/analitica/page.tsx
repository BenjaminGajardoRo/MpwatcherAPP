import Link from "next/link";
import type { Metadata } from "next";
import { Building2, Info, Lock, Trophy, Users } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { formatCLP, formatDate, shortRegion } from "@/lib/format";

export const metadata: Metadata = { title: "Analítica" };

type MyBids = {
  error?: string; rut?: string;
  resumen?: { ofertas: number; ganadas: number; tasa_adjudicacion_pct: number | null; monto_ganado: number | null };
  ultimas?: { codigo: string; nombre: string; organismo: string; fecha_adjudicacion: string | null; numero_oferentes: number | null; gano: boolean; monto_ofertado: number | null; monto_adjudicado: number | null; ganador: string | null }[];
  cobertura?: { desde: string; hasta: string };
};
type Competitors = { rubros: string[]; total_oferentes: number; competidores: { oferente: string; ofertas: number; ganadas: number; tasa_pct: number | null; monto_ganado: number | null; ultima: string }[] };
type Buyers = { compradores: { organismo: string; region: string; licitaciones: number; monto_adjudicado: number | null; oferentes_promedio: number | null; meses: number[] }[]; oferentes_promedio_rubro: number | null };

const MESES = ["", "ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];

export default async function AnalyticsPage() {
  const db = await createClient();
  const [{ data: profiles }, { data: access }, { data: myBids }] = await Promise.all([
    db.from("watch_profiles").select("categorias, name").eq("active", true),
    db.rpc("market_access"),
    db.rpc("tool_my_bids", { p_meses: 6 }),
  ]);
  const full = (access as { full: boolean } | null)?.full ?? false;
  const rubros = [...new Set((profiles ?? []).flatMap((p) => p.categorias as string[]))];
  const [{ data: comp }, { data: buyers }, { data: catalog }] = rubros.length
    ? await Promise.all([
        db.rpc("tool_competitors", { p_rubro: rubros.join(","), p_region: null, p_limit: full ? 15 : 3 }),
        db.rpc("tool_key_buyers", { p_rubro: rubros.join(","), p_region: null, p_limit: full ? 10 : 3 }),
        db.from("rubro_catalog").select("codigo, nombre").in("codigo", rubros),
      ])
    : [{ data: null }, { data: null }, { data: [] }];

  const mb = (myBids ?? {}) as MyBids;
  const c = comp as Competitors | null;
  const b = buyers as Buyers | null;

  return (
    <>
      <h1 className="font-display text-2xl font-bold text-primary-950 md:text-3xl">Analítica</h1>
      <p className="mt-1 text-sm text-muted">
        Tu desempeño y la competencia en tus rubros, con datos abiertos de ChileCompra
        {mb.cobertura?.desde ? ` (${mb.cobertura.desde} a ${mb.cobertura.hasta})` : ""}. Los datos se publican con ~1 mes de desfase.
      </p>

      {!full && (
        <p className="mt-6 flex items-center gap-2 rounded-md bg-primary-50 px-4 py-3 text-sm text-primary-900">
          <Lock className="size-4 shrink-0" aria-hidden /> Sin un plan vigente ves un resumen. Con un plan ves el ranking completo y el análisis de cada licitación.
        </p>
      )}

      {/* Mi desempeño */}
      <section className="card mt-6 p-5 md:p-6" aria-labelledby="desempeno">
        <h2 id="desempeno" className="flex items-center gap-2 font-semibold text-neutral-900"><Trophy className="size-4 text-primary-700" aria-hidden /> Tu desempeño (últimos 6 meses)</h2>
        {mb.error ? (
          <p className="mt-3 flex gap-2 text-sm text-neutral-700"><Info className="mt-0.5 size-4 shrink-0 text-primary-700" aria-hidden />{mb.error}</p>
        ) : (
          <>
            <dl className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-4">
              {[
                ["Ofertas presentadas", mb.resumen?.ofertas ?? 0],
                ["Adjudicadas", mb.resumen?.ganadas ?? 0],
                ["Tasa de adjudicación", mb.resumen?.tasa_adjudicacion_pct != null ? `${mb.resumen.tasa_adjudicacion_pct}%` : "—"],
                ["Monto adjudicado", formatCLP(mb.resumen?.monto_ganado ?? 0)],
              ].map(([k, v]) => (
                <div key={k as string} className="rounded-md bg-neutral-50 p-3">
                  <dt className="text-xs text-muted">{k}</dt>
                  <dd className="tabular mt-1 font-display text-xl font-bold text-primary-900">{v}</dd>
                </div>
              ))}
            </dl>
            {mb.ultimas?.length ? (
              <div className="mt-5 overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="text-xs text-muted"><tr><th className="py-2 pr-3 font-medium">Licitación</th><th className="px-3 py-2 font-medium">Resultado</th><th className="px-3 py-2 text-right font-medium">Tu oferta</th><th className="py-2 pl-3 font-medium">Ganador</th></tr></thead>
                  <tbody className="divide-y divide-border">
                    {mb.ultimas.slice(0, full ? 25 : 5).map((u) => (
                      <tr key={u.codigo} className="align-top">
                        <td className="py-2.5 pr-3">
                          <Link href={`/analitica/${encodeURIComponent(u.codigo)}`} className="font-medium text-primary-700 hover:underline">{u.nombre}</Link>
                          <p className="text-xs text-muted">{u.codigo} · {u.organismo} · {formatDate(u.fecha_adjudicacion)}</p>
                        </td>
                        <td className="px-3 py-2.5">{u.gano ? <span className="badge bg-success-50 text-success">Ganada</span> : <span className="badge bg-neutral-100 text-neutral-700">No adjudicada</span>}</td>
                        <td className="tabular px-3 py-2.5 text-right">{formatCLP(u.monto_ofertado)}</td>
                        <td className="py-2.5 pl-3 text-neutral-700">{u.gano ? "Tu empresa" : (u.ganador ?? "—")}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="mt-4 text-sm text-muted">No encontramos ofertas de tu empresa ({mb.rut}) en el período disponible.</p>
            )}
          </>
        )}
      </section>

      {!rubros.length ? (
        <section className="card mt-6 p-8 text-center text-sm text-neutral-700">
          Elige rubros en tus <Link href="/perfiles" className="text-primary-700 underline underline-offset-2">perfiles de búsqueda</Link> para ver competencia y compradores clave.
        </section>
      ) : (
        <div className="mt-6 grid gap-6 lg:grid-cols-2">
          <section className="card p-5 md:p-6" aria-labelledby="competencia">
            <h2 id="competencia" className="flex items-center gap-2 font-semibold text-neutral-900"><Users className="size-4 text-primary-700" aria-hidden /> Quiénes ganan en tus rubros</h2>
            <p className="mt-1 text-xs text-muted">{(catalog ?? []).map((r) => r.nombre).join(" · ")} · {c?.total_oferentes ?? 0} oferentes en total</p>
            <ol className="mt-4 space-y-3">
              {(c?.competidores ?? []).map((x, i) => (
                <li key={`${x.oferente}-${i}`} className="text-sm">
                  <div className="flex justify-between gap-3">
                    <span className="font-medium text-neutral-900"><span className="tabular mr-2 text-muted">{i + 1}.</span>{x.oferente}</span>
                    <span className="tabular shrink-0 text-neutral-700">{x.ganadas}/{x.ofertas} · {x.tasa_pct ?? 0}%</span>
                  </div>
                  <p className="tabular text-xs text-muted">{formatCLP(x.monto_ganado)} adjudicados</p>
                </li>
              ))}
            </ol>
          </section>

          <section className="card p-5 md:p-6" aria-labelledby="compradores">
            <h2 id="compradores" className="flex items-center gap-2 font-semibold text-neutral-900"><Building2 className="size-4 text-primary-700" aria-hidden /> Compradores clave</h2>
            <p className="mt-1 text-xs text-muted">Promedio de {b?.oferentes_promedio_rubro ?? "—"} oferentes por licitación en tus rubros</p>
            <ol className="mt-4 space-y-3">
              {(b?.compradores ?? []).map((x, i) => (
                <li key={`${x.organismo}-${i}`} className="text-sm">
                  <div className="flex justify-between gap-3">
                    <span className="font-medium text-neutral-900">{x.organismo}</span>
                    <span className="tabular shrink-0 text-neutral-700">{x.licitaciones} licit.</span>
                  </div>
                  <p className="text-xs text-muted">
                    {shortRegion(x.region)} · {formatCLP(x.monto_adjudicado)} · {x.oferentes_promedio ?? "—"} oferentes prom. · compra en {x.meses.map((m) => MESES[m]).join(", ")}
                  </p>
                </li>
              ))}
            </ol>
          </section>
        </div>
      )}
      <p className="mt-6 text-xs text-muted">Las personas naturales que participan como oferentes se muestran anonimizadas.</p>
    </>
  );
}
