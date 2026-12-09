"use client";

import { useEffect, useRef, useState } from "react";
import { AlertTriangle, Plus, X } from "lucide-react";
import { checkKeywords, type KeywordCheck } from "./assist-actions";

/**
 * Palabras clave como chips, validadas contra las licitaciones abiertas:
 * muestra cuántas calzan y propone corrección cuando no hay ninguna (posible error de tipeo).
 */
export function KeywordInput({
  name,
  value,
  onChange,
  max,
  placeholder,
  validate = true,
  disabled,
  known,
}: {
  name: string;
  value: string[];
  onChange: (v: string[]) => void;
  max?: number;
  placeholder: string;
  validate?: boolean;
  disabled?: boolean;
  known?: Record<string, KeywordCheck>;
}) {
  const [draft, setDraft] = useState("");
  const [checks, setChecks] = useState<Record<string, KeywordCheck>>(known ?? {});
  const pending = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (known) setChecks((c) => ({ ...c, ...known }));
  }, [known]);

  useEffect(() => {
    if (!validate) return;
    const missing = value.filter((k) => !checks[k] && !pending.current.has(k));
    if (!missing.length) return;
    missing.forEach((k) => pending.current.add(k));
    const t = setTimeout(async () => {
      const res = await checkKeywords(missing);
      setChecks((c) => ({ ...c, ...Object.fromEntries(res.map((r) => [r.keyword, r])) }));
      missing.forEach((k) => pending.current.delete(k));
    }, 400);
    return () => clearTimeout(t);
  }, [value, checks, validate]);

  const add = (raw: string) => {
    const parts = raw.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
    const next = [...value, ...parts.filter((p) => !value.includes(p))];
    onChange(max ? next.slice(0, max) : next);
    setDraft("");
  };
  const replace = (from: string, to: string) => onChange(value.map((k) => (k === from ? to : k)).filter((k, i, a) => a.indexOf(k) === i));
  const atLimit = max !== undefined && value.length >= max;
  const problems = value.filter((k) => checks[k]?.open_count === 0);

  return (
    <div>
      <div className={`input flex min-h-11 flex-wrap items-center gap-1.5 py-1.5 ${disabled ? "opacity-60" : ""}`}>
        <input type="hidden" name={name} value={value.join(",")} />
        {value.map((k) => {
          const c = checks[k];
          const bad = c?.open_count === 0;
          return (
            <span key={k} className={`badge py-1 ${bad ? "bg-warning-50 text-warning ring-1 ring-warning/30" : "bg-primary-50 text-primary-800"}`}>
              {bad && <AlertTriangle className="size-3" aria-hidden />}
              {k}
              {validate && c && c.open_count > 0 && (
                <span className="tabular rounded bg-white/70 px-1 text-[10px] text-primary-700" title={`${c.open_count} licitaciones abiertas la mencionan`}>
                  {c.open_count}
                </span>
              )}
              {!disabled && (
                <button type="button" onClick={() => onChange(value.filter((x) => x !== k))} aria-label={`Quitar ${k}`} className="rounded hover:bg-black/5">
                  <X className="size-3" />
                </button>
              )}
            </span>
          );
        })}
        {!atLimit && (
          <input
            className="min-w-32 flex-1 bg-transparent py-1 text-sm outline-none"
            value={draft}
            disabled={disabled}
            placeholder={value.length ? "" : placeholder}
            onChange={(e) => (e.target.value.endsWith(",") ? add(e.target.value) : setDraft(e.target.value))}
            onKeyDown={(e) => {
              if (e.key === "Enter") { e.preventDefault(); if (draft.trim()) add(draft); }
              if (e.key === "Backspace" && !draft && value.length) onChange(value.slice(0, -1));
            }}
            onBlur={() => draft.trim() && add(draft)}
          />
        )}
      </div>
      {problems.length > 0 && (
        <ul className="mt-2 space-y-1 text-xs text-warning">
          {problems.map((k) => (
            <li key={k} className="flex flex-wrap items-center gap-1.5">
              <AlertTriangle className="size-3.5" aria-hidden />
              «{k}» no aparece en ninguna licitación abierta.
              {checks[k]?.suggestion && (
                <button type="button" className="font-medium text-primary-700 underline underline-offset-2" onClick={() => replace(k, checks[k].suggestion!)}>
                  ¿Quisiste decir «{checks[k].suggestion}»?
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {atLimit && <p className="hint">Llegaste al máximo de palabras clave de tu plan.</p>}
    </div>
  );
}

/** Chips clicables para agregar sugerencias. */
export function SuggestionChips({ items, selected, onAdd, disabled }: { items: string[]; selected: string[]; onAdd: (k: string) => void; disabled?: boolean }) {
  const free = items.filter((k) => !selected.includes(k));
  if (!free.length) return null;
  return (
    <div className="flex flex-wrap gap-1.5">
      {free.map((k) => (
        <button
          key={k}
          type="button"
          disabled={disabled}
          onClick={() => onAdd(k)}
          className="badge border border-dashed border-primary-500/50 bg-surface py-1 text-primary-700 hover:bg-primary-50 disabled:opacity-50"
        >
          <Plus className="size-3" aria-hidden /> {k}
        </button>
      ))}
    </div>
  );
}
