"use client";

import { useState, useTransition } from "react";
import { Bookmark, BookmarkCheck, Loader2, ThumbsDown, Undo2 } from "lucide-react";
import { setTenderStatus, type TenderStatus } from "./actions";

/**
 * Acciones de una tarjeta con respuesta inmediata: el cambio se refleja al tiro
 * y el servidor confirma en segundo plano (si falla, se revierte y se avisa).
 */
export function CardActions({ codigo, status }: { codigo: string; status: string }) {
  const [current, setCurrent] = useState(status);
  const [error, setError] = useState<string>();
  const [pending, start] = useTransition();
  const tracked = ["saved", "preparing", "submitted"].includes(current);

  const change = (next: TenderStatus) => {
    const prev = current;
    setCurrent(next);
    setError(undefined);
    start(async () => {
      const r = await setTenderStatus(codigo, next);
      if (r.error) {
        setCurrent(prev);
        setError(r.error);
      }
    });
  };

  const btn = "btn-ghost px-3 py-1.5";
  return (
    <div className="flex flex-col items-end gap-1">
      <div className="flex flex-wrap items-center gap-1">
        {pending && <Loader2 className="size-4 animate-spin text-muted" aria-label="Guardando" />}
        {tracked ? (
          <>
            <span className="flex items-center gap-1 px-3 py-1.5 text-sm text-success"><BookmarkCheck className="size-4" aria-hidden /> En seguimiento</span>
            <button type="button" className={`${btn} text-neutral-600`} onClick={() => change("seen")}>Quitar</button>
          </>
        ) : current === "dismissed" ? (
          <>
            <span className="px-3 py-1.5 text-sm text-muted">Descartada</span>
            <button type="button" className={`${btn} text-neutral-600`} onClick={() => change("seen")}><Undo2 className="size-4" aria-hidden /> Restaurar</button>
          </>
        ) : (
          <>
            <button type="button" className={btn} onClick={() => change("saved")}><Bookmark className="size-4" aria-hidden /> Seguir</button>
            <button type="button" className={`${btn} text-neutral-600`} onClick={() => change("dismissed")} title="No me interesa (nos ayuda a mejorar)">
              <ThumbsDown className="size-4" aria-hidden /> No me sirve
            </button>
          </>
        )}
      </div>
      {error && <p role="alert" className="max-w-xs text-right text-xs text-danger">{error}</p>}
    </div>
  );
}
