"use client";

import { useState, useTransition } from "react";
import { Copy, KeyRound, Loader2, Lock, Trash2 } from "lucide-react";
import { createApiKey, revokeApiKey } from "./api-actions";

export type ApiKey = { id: string; name: string; prefix: string; last_used_at: string | null; created_at: string };

export function ApiKeys({ keys, enabled, endpoint }: { keys: ApiKey[]; enabled: boolean; endpoint: string }) {
  const [items, setItems] = useState(keys);
  const [name, setName] = useState("");
  const [token, setToken] = useState<string>();
  const [error, setError] = useState<string>();
  const [copied, setCopied] = useState(false);
  const [pending, start] = useTransition();

  if (!enabled) {
    return (
      <p className="flex items-center gap-2 rounded-md bg-primary-50 px-3 py-2 text-sm text-primary-800">
        <Lock className="size-4 shrink-0" aria-hidden /> Disponible en el plan Pro: conecta asistentes de IA a tus datos de MPWatcher mediante MCP.
      </p>
    );
  }

  const create = () =>
    start(async () => {
      setError(undefined);
      const r = await createApiKey(name);
      if (r.error) return setError(r.error);
      setToken(r.token);
      setItems((cur) => [r.key!, ...cur]);
      setName("");
    });

  return (
    <div className="space-y-4">
      {token && (
        <div className="rounded-md border border-warning/40 bg-warning-50 p-3 text-sm">
          <p className="font-semibold text-warning">Copia tu clave ahora: no volverá a mostrarse.</p>
          <div className="mt-2 flex items-center gap-2">
            <code className="flex-1 overflow-x-auto rounded bg-surface px-2 py-1.5 text-xs">{token}</code>
            <button type="button" className="btn-secondary px-2 py-1.5" onClick={() => { navigator.clipboard.writeText(token); setCopied(true); }}>
              <Copy className="size-4" aria-hidden /> {copied ? "Copiada" : "Copiar"}
            </button>
          </div>
        </div>
      )}
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); create(); }}>
        <label htmlFor="key-name" className="sr-only">Nombre de la clave</label>
        <input id="key-name" className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} placeholder="Ej: Asistente de Ventas" />
        <button className="btn-primary shrink-0" disabled={pending || name.trim().length < 2}>
          {pending ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <KeyRound className="size-4" aria-hidden />} Crear clave
        </button>
      </form>
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      {items.length > 0 && (
        <ul className="divide-y divide-border rounded-md border border-border text-sm">
          {items.map((k) => (
            <li key={k.id} className="flex items-center justify-between gap-3 px-3 py-2.5">
              <span>
                <span className="font-medium">{k.name}</span> <code className="text-xs text-muted">{k.prefix}…</code>
                <span className="block text-xs text-muted">{k.last_used_at ? `Último uso: ${new Date(k.last_used_at).toLocaleString("es-CL")}` : "Sin uso"}</span>
              </span>
              <button type="button" className="rounded p-1.5 text-muted hover:bg-danger-50 hover:text-danger" aria-label={`Revocar ${k.name}`}
                onClick={() => { setItems((cur) => cur.filter((x) => x.id !== k.id)); start(() => revokeApiKey(k.id)); }}>
                <Trash2 className="size-4" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <details className="text-sm">
        <summary className="cursor-pointer font-medium text-primary-700">Cómo conectar un asistente de IA (MCP)</summary>
        <div className="mt-2 space-y-2 text-neutral-700">
          <p>URL del servidor MCP (HTTP):</p>
          <code className="block overflow-x-auto rounded bg-neutral-50 px-2 py-1.5 text-xs">{endpoint}</code>
          <p>Encabezado de autenticación: <code className="text-xs">Authorization: Bearer mpw_…</code>. Ejemplo de configuración:</p>
          <pre className="overflow-x-auto rounded bg-neutral-50 p-2 text-xs">{JSON.stringify({ mcpServers: { mpwatcher: { type: "http", url: endpoint, headers: { Authorization: "Bearer mpw_TU_CLAVE" } } } }, null, 2)}</pre>
          <p className="text-xs text-muted">Herramientas de solo lectura · 1.000 llamadas diarias por clave · máximo 5 claves activas.</p>
        </div>
      </details>
    </div>
  );
}
