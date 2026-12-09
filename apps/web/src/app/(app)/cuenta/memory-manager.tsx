"use client";

import { useState, useTransition } from "react";
import { Bot, Loader2, Plus, Trash2, UserRound } from "lucide-react";
import { addMemory, removeMemory } from "./memory-actions";

export type MemoryItem = { id: number; fact: string; source: string; created_at: string };

/** "Lo que MPWatcher sabe de tu empresa": ver, agregar y borrar preferencias que usa el asistente. */
export function MemoryManager({ initial }: { initial: MemoryItem[] }) {
  const [items, setItems] = useState(initial);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string>();
  const [pending, start] = useTransition();

  const add = () => {
    const fact = draft.trim();
    if (fact.length < 3) return;
    setError(undefined);
    start(async () => {
      const r = await addMemory(fact);
      if (r.error) return setError(r.error);
      if (r.item) setItems((cur) => [r.item!, ...cur]);
      setDraft("");
    });
  };

  const remove = (id: number) => {
    setItems((cur) => cur.filter((i) => i.id !== id));
    start(() => removeMemory(id));
  };

  return (
    <div className="space-y-4">
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); add(); }}>
        <label htmlFor="mem" className="sr-only">Nueva preferencia</label>
        <input id="mem" className="input" maxLength={300} value={draft} onChange={(e) => setDraft(e.target.value)}
          placeholder="Ej: No nos interesan licitaciones de arriendo" />
        <button className="btn-secondary shrink-0" disabled={pending || draft.trim().length < 3}>
          {pending ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Plus className="size-4" aria-hidden />} Agregar
        </button>
      </form>
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      {items.length ? (
        <ul className="divide-y divide-border rounded-md border border-border">
          {items.map((m) => (
            <li key={m.id} className="flex items-start justify-between gap-3 px-3 py-2.5 text-sm">
              <span className="flex items-start gap-2">
                {m.source === "asistente"
                  ? <Bot className="mt-0.5 size-4 shrink-0 text-primary-700" aria-label="Guardado por el asistente" />
                  : <UserRound className="mt-0.5 size-4 shrink-0 text-muted" aria-label="Agregado por ti" />}
                {m.fact}
              </span>
              <button type="button" onClick={() => remove(m.id)} className="rounded p-1 text-muted hover:bg-danger-50 hover:text-danger" aria-label={`Olvidar: ${m.fact}`}>
                <Trash2 className="size-4" />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted">Aún no hay preferencias guardadas. También puedes pedirle al asistente que recuerde algo.</p>
      )}
    </div>
  );
}
