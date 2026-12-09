import Link from "next/link";
import { Building2, Clock, MapPin, SlidersHorizontal } from "lucide-react";
import { closingIn, formatCLP, shortRegion } from "@/lib/format";

export type TenderCardData = {
  codigo: string;
  nombre: string;
  organismo_nombre: string | null;
  region: string | null;
  tipo: string | null;
  monto_estimado: number | null;
  moneda: string | null;
  fecha_cierre: string | null;
  tender_ai?: { summary: { resumen?: string }; rubro: string | null; apta_pyme: boolean | null } | null;
};

export function TenderCard({
  t,
  score,
  hits,
  actions,
  isNew,
  profiles,
}: {
  t: TenderCardData;
  score?: number;
  hits?: string[];
  actions?: React.ReactNode;
  isNew?: boolean;
  /** Perfiles que encontraron la licitación (se muestran como enlaces para filtrar) */
  profiles?: { name: string; href: string }[];
}) {
  const close = closingIn(t.fecha_cierre);
  const pct = score !== undefined ? Math.round(Math.min(1, score) * 100) : null;
  return (
    <article className="card group relative p-5 transition-shadow hover:shadow-md">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
        <span className="tabular font-medium text-neutral-700">{t.codigo}</span>
        {isNew && <span className="badge bg-primary-700 text-white">Nueva</span>}
        {t.tender_ai?.rubro && <span className="badge bg-neutral-100 text-neutral-700">{t.tender_ai.rubro}</span>}
        {profiles?.map((p) => (
          <Link key={p.href} href={p.href} className="badge relative z-10 bg-primary-50 text-primary-800 ring-1 ring-primary-100 hover:bg-primary-100" title="Ver solo este perfil">
            <SlidersHorizontal className="size-3" aria-hidden /> {p.name}
          </Link>
        ))}
      </div>
      <h3 className="mt-2 font-semibold leading-snug text-neutral-900">
        <Link href={`/oportunidades/${encodeURIComponent(t.codigo)}`} className="after:absolute after:inset-0 hover:text-primary-700">
          {t.nombre}
        </Link>
      </h3>
      {t.tender_ai?.summary?.resumen && <p className="mt-2 text-sm text-neutral-700">{t.tender_ai.summary.resumen}</p>}

      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-neutral-600">
        <span className="flex items-center gap-1"><Building2 className="size-3.5" aria-hidden />{t.organismo_nombre ?? "—"}</span>
        <span className="flex items-center gap-1"><MapPin className="size-3.5" aria-hidden />{shortRegion(t.region)}</span>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        {t.tipo && <span className="badge bg-neutral-100 text-neutral-700">{t.tipo}</span>}
        <span className="badge tabular bg-neutral-100 text-neutral-700">{formatCLP(t.monto_estimado, t.moneda ?? "CLP")}</span>
        {t.tender_ai?.apta_pyme && <span className="badge bg-success-50 text-success">Apta para pyme</span>}
        <span className={`badge ${close.urgent ? "bg-danger-50 text-danger" : "bg-warning-50 text-warning"}`}>
          <Clock className="size-3" aria-hidden /> {close.label}
        </span>
      </div>

      {(pct !== null || actions) && (
        <div className="relative z-10 mt-4 flex flex-wrap items-end justify-between gap-4 border-t border-border pt-4">
          {pct !== null && (
            <div className="min-w-48 flex-1">
              <div className="mb-1 flex justify-between text-xs">
                <span className="text-muted">
                  Coincidencia{hits?.length ? <> · <span className="text-neutral-700">{hits.join(", ")}</span></> : null}
                </span>
                <span className="tabular font-semibold text-primary-800">{pct}%</span>
              </div>
              <div className="h-1.5 rounded-full bg-neutral-100" role="meter" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Coincidencia con tu perfil">
                <div className="h-1.5 rounded-full bg-primary-600" style={{ width: `${pct}%` }} />
              </div>
            </div>
          )}
          {actions}
        </div>
      )}
    </article>
  );
}
