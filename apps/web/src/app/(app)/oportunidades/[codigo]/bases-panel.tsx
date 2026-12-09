"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, CalendarPlus, FileText, Loader2, RefreshCw, ShieldCheck, Upload } from "lucide-react";
import type { Checklist } from "@/lib/agent/bases";
import { saveChecklistProgress } from "./bases-actions";

type Props = {
  codigo: string;
  fichaUrl: string;
  checklist: { data: Checklist; progress: Record<string, boolean>; files: { nombre: string }[]; created_at: string } | null;
  quota: { used: number; limit: number };
};

const CATEGORIAS: Record<string, string> = { administrativo: "Administrativos", tecnico: "Técnicos", economico: "Económicos" };

function Uploader({ codigo, onDone, compact }: { codigo: string; onDone: () => void; compact?: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    setBusy(true);
    setError(undefined);
    const fd = new FormData();
    files.forEach((f) => fd.append("files", f));
    try {
      const r = await fetch(`/api/bases/${encodeURIComponent(codigo)}`, { method: "POST", body: fd });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error ?? "No pudimos analizar las bases.");
      setFiles([]);
      onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Error inesperado.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={compact ? "" : "mt-3"}>
      <input
        ref={input}
        type="file"
        accept="application/pdf"
        multiple
        className="sr-only"
        onChange={(e) => setFiles(Array.from(e.target.files ?? []).slice(0, 3))}
      />
      {files.length > 0 && (
        <ul className="mb-2 space-y-1 text-xs text-neutral-700">
          {files.map((f) => <li key={f.name} className="flex items-center gap-1.5"><FileText className="size-3.5" aria-hidden /> {f.name} ({(f.size / 1024 / 1024).toFixed(1)} MB)</li>)}
        </ul>
      )}
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn-secondary" onClick={() => input.current?.click()} disabled={busy}>
          <Upload className="size-4" aria-hidden /> {files.length ? "Cambiar archivos" : "Elegir PDF (máx. 3)"}
        </button>
        {files.length > 0 && (
          <button type="button" className="btn-primary" onClick={submit} disabled={busy}>
            {busy ? <Loader2 className="size-4 animate-spin" aria-hidden /> : null} {busy ? "Analizando… (hasta 1 min)" : "Analizar bases"}
          </button>
        )}
      </div>
      {error && <p role="alert" className="mt-2 text-sm text-danger">{error}</p>}
    </div>
  );
}

export function BasesPanel({ codigo, fichaUrl, checklist, quota }: Props) {
  const router = useRouter();
  const [progress, setProgress] = useState<Record<string, boolean>>(checklist?.progress ?? {});
  const [, start] = useTransition();
  const [redo, setRedo] = useState(false);
  const left = quota.limit < 0 ? Infinity : quota.limit - quota.used;

  const toggle = (key: string) => {
    const next = { ...progress, [key]: !progress[key] };
    setProgress(next);
    start(() => saveChecklistProgress(codigo, next));
  };
  const Check = ({ id, children }: { id: string; children: React.ReactNode }) => (
    <label className="flex cursor-pointer items-start gap-2 py-1">
      <input type="checkbox" checked={!!progress[id]} onChange={() => toggle(id)} className="mt-1 size-4 shrink-0 accent-primary-700" />
      <span className={progress[id] ? "text-muted line-through" : ""}>{children}</span>
    </label>
  );

  if (!checklist || redo) {
    return (
      <section className="card p-5 md:p-6" aria-labelledby="bases">
        <h2 id="bases" className="flex items-center gap-2 font-semibold text-neutral-900"><FileText className="size-4 text-primary-700" aria-hidden /> Checklist de postulación con IA</h2>
        <ol className="mt-3 list-decimal space-y-1 pl-5 text-sm text-neutral-700">
          <li>Descarga las bases desde la <a href={fichaUrl} target="_blank" rel="noopener noreferrer" className="text-primary-700 underline underline-offset-2">ficha oficial</a> (sección «Anexos» o «Adjuntos»).</li>
          <li>Súbelas aquí y obtén requisitos, garantías, criterios de evaluación, fechas y documentos a presentar.</li>
        </ol>
        <p className="mt-2 flex items-center gap-1.5 text-xs text-muted"><ShieldCheck className="size-3.5" aria-hidden /> Los PDF no se guardan: solo conservamos el checklist.</p>
        {left > 0 ? (
          <Uploader codigo={codigo} onDone={() => { setRedo(false); router.refresh(); }} />
        ) : (
          <p className="mt-3 text-sm text-warning">Usaste los {quota.limit} análisis de bases de tu plan este mes.</p>
        )}
        {Number.isFinite(left) && left > 0 && <p className="mt-2 text-xs text-muted">Te quedan {left} análisis este mes.</p>}
        {redo && <button type="button" className="btn-ghost mt-2 px-2 py-1 text-sm" onClick={() => setRedo(false)}>Cancelar</button>}
      </section>
    );
  }

  const d = checklist.data;
  const total = d.requisitos.length + d.documentos.length;
  const done = Object.entries(progress).filter(([k, v]) => v && (k.startsWith("r") || k.startsWith("d"))).length;

  return (
    <section className="card p-5 md:p-6" aria-labelledby="bases">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="bases" className="flex items-center gap-2 font-semibold text-neutral-900"><FileText className="size-4 text-primary-700" aria-hidden /> Checklist de postulación</h2>
          <p className="mt-1 text-xs text-muted">A partir de: {checklist.files.map((f) => f.nombre).join(", ")}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <a href={`/api/ics/${encodeURIComponent(codigo)}`} className="btn-secondary px-3 py-1.5 text-sm"><CalendarPlus className="size-4" aria-hidden /> Agregar fechas al calendario</a>
          <button type="button" className="btn-ghost px-3 py-1.5 text-sm" onClick={() => setRedo(true)}><RefreshCw className="size-4" aria-hidden /> Volver a analizar</button>
        </div>
      </div>

      {total > 0 && (
        <div className="mt-4">
          <div className="mb-1 flex justify-between text-xs"><span className="text-muted">Avance</span><span className="tabular font-medium">{done}/{total}</span></div>
          <div className="h-1.5 rounded-full bg-neutral-100"><div className="h-1.5 rounded-full bg-success" style={{ width: `${(done / total) * 100}%` }} /></div>
        </div>
      )}

      <p className="mt-4 text-sm text-neutral-800">{d.resumen}</p>

      {d.alertas.length > 0 && (
        <div className="mt-4 rounded-md bg-warning-50 p-3 text-sm">
          <p className="flex items-center gap-1.5 font-semibold text-warning"><AlertTriangle className="size-4" aria-hidden /> Atención</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-5 text-neutral-800">{d.alertas.map((a) => <li key={a}>{a}</li>)}</ul>
        </div>
      )}

      {(["administrativo", "tecnico", "economico"] as const).map((cat) => {
        const items = d.requisitos.map((r, i) => ({ ...r, i })).filter((r) => r.categoria === cat);
        if (!items.length) return null;
        return (
          <div key={cat} className="mt-5">
            <h3 className="text-sm font-semibold text-neutral-900">Requisitos {CATEGORIAS[cat]}</h3>
            <div className="mt-1 text-sm text-neutral-700">
              {items.map((r) => (
                <Check key={r.i} id={`r${r.i}`}>
                  {r.descripcion}
                  {!r.obligatorio && <span className="ml-1 text-xs text-muted">(opcional)</span>}
                  {r.referencia && <span className="ml-1 text-xs text-muted">· {r.referencia}</span>}
                </Check>
              ))}
            </div>
          </div>
        );
      })}

      {d.documentos.length > 0 && (
        <div className="mt-5">
          <h3 className="text-sm font-semibold text-neutral-900">Documentos a presentar</h3>
          <div className="mt-1 text-sm text-neutral-700">
            {d.documentos.map((doc, i) => (
              <Check key={i} id={`d${i}`}>{doc.nombre}{doc.observacion && <span className="ml-1 text-xs text-muted">· {doc.observacion}</span>}</Check>
            ))}
          </div>
        </div>
      )}

      {d.garantias.length > 0 && (
        <div className="mt-5">
          <h3 className="text-sm font-semibold text-neutral-900">Garantías</h3>
          <ul className="mt-1 space-y-1 text-sm text-neutral-700">
            {d.garantias.map((g, i) => <li key={i}><strong>{g.tipo}:</strong> {g.monto} · vigencia {g.vigencia}{g.observacion ? ` · ${g.observacion}` : ""}</li>)}
          </ul>
        </div>
      )}

      {d.criterios_evaluacion.length > 0 && (
        <div className="mt-5">
          <h3 className="text-sm font-semibold text-neutral-900">Criterios de evaluación</h3>
          <ul className="mt-2 space-y-2 text-sm">
            {d.criterios_evaluacion.map((c, i) => (
              <li key={i}>
                <div className="flex justify-between gap-2"><span className="text-neutral-800">{c.criterio}</span>{c.ponderacion_pct != null && <span className="tabular font-semibold text-primary-800">{c.ponderacion_pct}%</span>}</div>
                {c.ponderacion_pct != null && <div className="mt-1 h-1.5 rounded-full bg-neutral-100"><div className="h-1.5 rounded-full bg-primary-600" style={{ width: `${Math.min(100, c.ponderacion_pct)}%` }} /></div>}
                {c.detalle && <p className="mt-1 text-xs text-muted">{c.detalle}</p>}
              </li>
            ))}
          </ul>
        </div>
      )}

      {d.fechas.length > 0 && (
        <div className="mt-5">
          <h3 className="text-sm font-semibold text-neutral-900">Fechas clave</h3>
          <ul className="mt-1 space-y-1 text-sm text-neutral-700">{d.fechas.map((f, i) => <li key={i}><span className="tabular font-medium">{f.fecha}</span> · {f.hito}{f.detalle ? ` (${f.detalle})` : ""}</li>)}</ul>
        </div>
      )}

      {d.multas.length > 0 && (
        <div className="mt-5">
          <h3 className="text-sm font-semibold text-neutral-900">Multas y sanciones</h3>
          <ul className="mt-1 list-disc space-y-0.5 pl-5 text-sm text-neutral-700">{d.multas.map((m) => <li key={m}>{m}</li>)}</ul>
        </div>
      )}

      <p className="mt-5 text-xs text-muted">Generado con IA a partir de los documentos subidos. Verifica siempre las bases oficiales antes de postular.</p>
    </section>
  );
}
