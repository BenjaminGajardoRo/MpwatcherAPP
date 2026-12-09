"use client";

import { useMemo, useState } from "react";
import { Check, Search, X } from "lucide-react";
import type { Rubro } from "./assist-actions";

const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** Selector de rubros (familias UNSPSC) con búsqueda y conteo de licitaciones. */
export function RubroPicker({
  catalog,
  value,
  onChange,
  max = 8,
}: {
  catalog: Rubro[];
  value: string[];
  onChange: (v: string[]) => void;
  max?: number;
}) {
  const [q, setQ] = useState("");
  const byCode = useMemo(() => new Map(catalog.map((r) => [r.codigo, r])), [catalog]);

  const results = useMemo(() => {
    const nq = norm(q.trim());
    const list = nq
      ? catalog.filter((r) => norm(`${r.nombre} ${r.segmento} ${r.productos.join(" ")} ${r.sugeridas.join(" ")}`).includes(nq))
      : catalog;
    return list.filter((r) => !value.includes(r.codigo)).slice(0, nq ? 12 : 8);
  }, [catalog, q, value]);

  const toggle = (codigo: string) =>
    onChange(value.includes(codigo) ? value.filter((c) => c !== codigo) : value.length < max ? [...value, codigo] : value);

  return (
    <div>
      <input type="hidden" name="categorias" value={value.join(",")} />
      {value.length > 0 && (
        <ul className="mb-3 flex flex-wrap gap-2" aria-label="Rubros seleccionados">
          {value.map((c) => (
            <li key={c} className="flex items-center gap-1.5 rounded-md bg-primary-700 py-1 pl-2.5 pr-1.5 text-sm text-white">
              <Check className="size-3.5" aria-hidden />
              {byCode.get(c)?.nombre ?? `Rubro ${c}`}
              <button type="button" onClick={() => toggle(c)} className="rounded p-0.5 hover:bg-white/20" aria-label="Quitar rubro">
                <X className="size-3.5" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" aria-hidden />
        <input
          className="input pl-9"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Busca tu rubro: aseo, computadores, alimentos, construcción…"
          aria-label="Buscar rubro"
        />
      </div>
      <ul className="mt-2 divide-y divide-border overflow-hidden rounded-md border border-border">
        {results.map((r) => (
          <li key={r.codigo}>
            <button
              type="button"
              onClick={() => toggle(r.codigo)}
              disabled={value.length >= max}
              className="flex w-full items-center justify-between gap-3 px-3 py-2.5 text-left text-sm hover:bg-primary-50 disabled:opacity-50"
            >
              <span>
                <span className="font-medium text-neutral-900">{r.nombre}</span>
                <span className="block text-xs text-muted">{r.segmento}</span>
              </span>
              <span className="tabular shrink-0 text-xs text-muted">{r.licitaciones} licitaciones</span>
            </button>
          </li>
        ))}
        {!results.length && <li className="px-3 py-3 text-sm text-muted">Sin rubros que coincidan. Prueba con otra palabra.</li>}
      </ul>
    </div>
  );
}
