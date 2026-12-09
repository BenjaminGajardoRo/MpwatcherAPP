"use client";

import { useState, useTransition } from "react";
import { Loader2, Trash2 } from "lucide-react";
import { deleteProfile } from "./actions";

/** Elimina un perfil pidiendo confirmación en dos pasos. */
export function DeleteProfile({ id, name }: { id: string; name: string }) {
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string>();
  const [pending, start] = useTransition();

  if (!asking) {
    return (
      <button type="button" className="btn-ghost px-2 py-1.5 text-danger hover:bg-danger-50" aria-label={`Eliminar el perfil ${name}`} onClick={() => setAsking(true)}>
        <Trash2 className="size-4" />
      </button>
    );
  }
  return (
    <div role="alertdialog" aria-label={`Confirmar eliminación de ${name}`} className="max-w-xs rounded-md border border-danger/30 bg-danger-50 p-3 text-sm">
      <p className="text-neutral-800">¿Eliminar «{name}»? Se quitan sus coincidencias. Lo que sigues o descartaste se conserva.</p>
      {error && <p role="alert" className="mt-1 text-danger">{error}</p>}
      <div className="mt-2 flex gap-2">
        <button
          type="button" disabled={pending} className="btn-ghost px-3 py-1 text-danger"
          onClick={() => start(async () => { const r = await deleteProfile(id); if (r.error) setError(r.error); })}
        >
          {pending && <Loader2 className="size-4 animate-spin" aria-hidden />} Sí, eliminar
        </button>
        <button type="button" autoFocus disabled={pending} className="btn-ghost px-3 py-1" onClick={() => { setAsking(false); setError(undefined); }}>Cancelar</button>
      </div>
    </div>
  );
}
