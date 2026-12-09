"use client";

import { useEffect, useId, useRef, useState, useTransition } from "react";
import { Building2, CheckCircle2, Info, Loader2, Search, Sparkles } from "lucide-react";
import { formatRut, isValidRut } from "@/lib/rut";
import { shortRegion } from "@/lib/format";
import { lookupCompany, searchCompanies, suggestFromDescription, type AssistResult, type SupplierHit } from "./assist-actions";

export type Company = NonNullable<AssistResult["company"]>;

/** Buscador de empresa por nombre o RUT con autocompletado (directorio de proveedores del Estado). */
function CompanySearch({ onPick, busy }: { onPick: (rut: string) => void; busy: boolean }) {
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<SupplierHit[]>([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [searching, setSearching] = useState(false);
  const reqId = useRef(0);
  const listId = useId();
  const rutLike = isValidRut(q);

  useEffect(() => {
    const term = q.trim();
    if (term.length < 3) { setHits([]); return; }
    const id = ++reqId.current;
    setSearching(true);
    const t = setTimeout(async () => {
      const res = await searchCompanies(term);
      if (id !== reqId.current) return;   // respuesta vieja
      setHits(res);
      setActive(0);
      setOpen(true);
      setSearching(false);
    }, 220);
    return () => clearTimeout(t);
  }, [q]);

  const pick = (rut: string) => {
    setOpen(false);
    onPick(rut);
  };

  return (
    <div className="relative">
      <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" aria-hidden />
      <input
        className="input pl-9 pr-9"
        value={q}
        disabled={busy}
        onChange={(e) => setQ(e.target.value)}
        onFocus={() => hits.length && setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") { e.preventDefault(); setActive((a) => Math.min(a + 1, hits.length - 1)); setOpen(true); }
          if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
          if (e.key === "Escape") setOpen(false);
          if (e.key === "Enter") {
            e.preventDefault();
            if (open && hits[active]) pick(hits[active].rut);
            else if (rutLike) pick(q);
          }
        }}
        placeholder="Escribe el nombre o RUT de tu empresa"
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={open && hits[active] ? `${listId}-${active}` : undefined}
        aria-label="Nombre o RUT de tu empresa"
        autoComplete="off"
      />
      {(searching || busy) && <Loader2 className="absolute right-3 top-1/2 size-4 -translate-y-1/2 animate-spin text-muted" aria-hidden />}

      {open && q.trim().length >= 3 && !searching && (
        <ul id={listId} role="listbox" className="absolute z-30 mt-1 max-h-80 w-full overflow-auto rounded-md border border-border bg-surface py-1 shadow-lg">
          {hits.map((h, i) => (
            <li
              key={h.rut}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === active}
              onMouseDown={(e) => { e.preventDefault(); pick(h.rut); }}
              onMouseEnter={() => setActive(i)}
              className={`cursor-pointer px-3 py-2 text-sm ${i === active ? "bg-primary-50" : ""}`}
            >
              <span className="flex items-baseline justify-between gap-3">
                <span className="font-medium text-neutral-900">{h.nombre}</span>
                <span className="tabular shrink-0 text-xs text-muted">{formatRut(h.rut)}</span>
              </span>
              <span className="block truncate text-xs text-muted">
                {[h.actividad?.toLowerCase(), h.comuna, shortRegion(h.region)].filter((x) => x && x !== "—").join(" · ")}
              </span>
            </li>
          ))}
          {!hits.length && (
            <li className="px-3 py-2.5 text-sm text-muted">
              {rutLike ? (
                <button type="button" className="text-left text-primary-700 underline underline-offset-2" onMouseDown={(e) => { e.preventDefault(); pick(q); }}>
                  No está en el directorio. Consultar el RUT {formatRut(q)} directamente en Mercado Público
                </button>
              ) : (
                "Sin resultados. Prueba con otra parte del nombre o ingresa el RUT."
              )}
            </li>
          )}
        </ul>
      )}
    </div>
  );
}

/** Paso 0: identifica la empresa (nombre o RUT) o recibe una descripción, y propone el perfil. */
export function CompanyAssist({
  initialCompany,
  onSuggestion,
}: {
  initialRut?: string | null;
  initialCompany?: Company | null;
  onSuggestion: (r: AssistResult) => void;
}) {
  const [company, setCompany] = useState<Company | null>(initialCompany ?? null);
  const [error, setError] = useState<string>();
  const [mode, setMode] = useState<"buscar" | "texto">("buscar");
  const [texto, setTexto] = useState("");
  const [pending, start] = useTransition();
  const [lookingRut, setLookingRut] = useState<string>();

  const run = (fn: () => Promise<AssistResult>) =>
    start(async () => {
      setError(undefined);
      const r = await fn();
      if (r.company) setCompany(r.company);
      if (r.error) setError(r.error);
      if (r.suggestion) onSuggestion(r);
      setLookingRut(undefined);
    });

  return (
    <section className="card" aria-labelledby="empresa">
      <div className="rounded-t-lg border-b border-border bg-primary-50/60 p-5 md:p-6">
        <h2 id="empresa" className="flex items-center gap-2 font-semibold text-neutral-900">
          <Sparkles className="size-4 text-primary-700" aria-hidden /> Configúralo automáticamente
        </h2>
        <p className="mt-1 text-sm text-neutral-700">
          Busca tu empresa y te proponemos rubros y palabras clave según lo que ya le has vendido al Estado.
        </p>

        <div className="mt-4 flex gap-1 text-sm" role="tablist">
          {(["buscar", "texto"] as const).map((m) => (
            <button
              key={m}
              type="button"
              role="tab"
              aria-selected={mode === m}
              onClick={() => setMode(m)}
              className={`rounded-md px-3 py-1.5 ${mode === m ? "bg-surface font-medium text-primary-800 shadow-sm ring-1 ring-border" : "text-muted hover:text-neutral-900"}`}
            >
              {m === "buscar" ? "Buscar mi empresa" : "Empresa nueva / sin ventas al Estado"}
            </button>
          ))}
        </div>

        {mode === "buscar" ? (
          <div className="mt-3">
            <CompanySearch busy={pending} onPick={(rut) => { setLookingRut(rut); run(() => lookupCompany(rut)); }} />
            <p className="hint">
              {pending && lookingRut
                ? "Analizando tu historial de ventas y generando sugerencias…"
                : "Directorio de proveedores con ventas al Estado (datos abiertos de ChileCompra)."}
            </p>
          </div>
        ) : (
          <div className="mt-3 space-y-2">
            <label htmlFor="texto" className="sr-only">Describe tu negocio</label>
            <textarea
              id="texto"
              className="input min-h-20"
              value={texto}
              onChange={(e) => setTexto(e.target.value)}
              placeholder="Ej: Somos una empresa de Temuco que vende uniformes clínicos, ropa de trabajo y bordados corporativos."
            />
            <button type="button" className="btn-primary" disabled={texto.trim().length < 10 || pending} onClick={() => run(() => suggestFromDescription(texto))}>
              {pending ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Sparkles className="size-4" aria-hidden />}
              {pending ? "Generando sugerencias…" : "Sugerir rubros y palabras clave"}
            </button>
            <p className="hint">La IA propone rubros y palabras clave a partir de tu descripción. Podrás editarlos.</p>
          </div>
        )}
      </div>

      {error && (
        <p role="alert" className="flex gap-2 border-b border-border bg-warning-50 px-5 py-3 text-sm text-warning md:px-6">
          <Info className="size-4 shrink-0 translate-y-0.5" aria-hidden /> {error}
        </p>
      )}

      {company && (
        <div className="p-5 md:p-6">
          {company.found ? (
            <div className="flex gap-3">
              <Building2 className="mt-0.5 size-5 shrink-0 text-primary-700" aria-hidden />
              <div className="min-w-0 text-sm">
                <p className="flex flex-wrap items-center gap-2 font-semibold text-neutral-900">
                  {company.razon_social}
                  <span className="badge bg-success-50 text-success"><CheckCircle2 className="size-3" aria-hidden /> Proveedor del Estado</span>
                </p>
                <p className="tabular text-muted">{company.rut}{company.comuna ? ` · ${company.comuna}` : ""}{company.region ? `, ${shortRegion(company.region)}` : ""}</p>
                {company.actividad && <p className="mt-2"><span className="text-muted">Giro:</span> {company.actividad.toLowerCase()}</p>}
                {company.historial.length > 0 ? (
                  <p className="mt-1">
                    <span className="text-muted">Ha vendido en:</span> {company.historial.map((h) => h.nombre).join(" · ")}
                  </p>
                ) : (
                  <p className="mt-1 text-muted">Sin órdenes de compra recientes; usamos la razón social y el giro.</p>
                )}
              </div>
            </div>
          ) : (
            <p className="flex gap-2 text-sm text-neutral-700">
              <Info className="size-4 shrink-0 translate-y-0.5 text-primary-700" aria-hidden />
              El RUT {company.rut} no aparece registrado como proveedor en Mercado Público. Usa «Empresa nueva» para que la IA te sugiera rubros a partir de una descripción.
            </p>
          )}
        </div>
      )}
    </section>
  );
}
