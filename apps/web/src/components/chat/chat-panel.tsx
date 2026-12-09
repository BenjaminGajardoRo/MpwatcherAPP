"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, type UIMessage } from "ai";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { Check, Loader2, MessageSquarePlus, Search, Send, Sparkles, Square, ThumbsDown, ThumbsUp, X } from "lucide-react";
import { MAX_CHAT_CHARS, OUT_OF_SCOPE_TEXT } from "@/lib/agent/scope";
import { followUps } from "@/lib/agent/follow-ups";
import { getChatQuota, rateMessage } from "./actions";

// Se carga solo al abrir el asistente (mantiene liviano el resto de la app)
// Mensajes listos: al tocarlos se envían tal cual
const SUGERENCIAS = [
  { corto: "¿Qué me recomiendas?", texto: "¿Qué licitaciones me recomiendas según mis perfiles y por qué?" },
  { corto: "¿Qué hay hoy?", texto: "¿Qué oportunidades nuevas hay hoy para mí?" },
  { corto: "¿Qué cierra pronto?", texto: "¿Qué licitaciones de mis perfiles cierran esta semana?" },
  { corto: "Mi seguimiento", texto: "¿Cómo van las licitaciones que estoy siguiendo?" },
  { corto: "Mis novedades", texto: "¿Qué novedades tengo?" },
  { corto: "Mi competencia", texto: "¿Con quién compito en mi rubro y a qué precios ganan?" },
  { corto: "¿Quién compra más?", texto: "¿Qué organismos compran más en mi rubro?" },
  { corto: "¿Qué puedes hacer?", texto: "¿En qué me puedes ayudar?" },
];

const TOOL_LABELS: Record<string, string> = {
  buscar_licitaciones: "Buscando licitaciones",
  ver_licitacion: "Revisando la ficha",
  mis_oportunidades: "Revisando tus oportunidades",
  mis_perfiles: "Revisando tus perfiles",
  estadisticas_mercado: "Calculando estadísticas",
  licitaciones_en_seguimiento: "Revisando tu seguimiento",
  mis_novedades: "Revisando tus novedades",
  mis_ofertas_historicas: "Revisando tu historial de ofertas",
  analizar_ofertas_licitacion: "Analizando las ofertas",
  competidores: "Analizando la competencia",
  competidores_clave: "Buscando tus competidores clave",
  competidores_rastreados: "Revisando la competencia que rastreas",
  ficha_competidor: "Revisando al competidor",
  compradores_clave: "Buscando compradores clave",
  adjudicaciones_similares: "Buscando adjudicaciones similares",
  recordar_preferencia: "Guardando preferencia",
  olvidar_preferencia: "Olvidando preferencia",
  seguir_licitacion: "Agregando a seguimiento",
  dejar_de_seguir: "Quitando del seguimiento",
};

const HIDDEN_TOOLS = new Set(["tool-fuera_de_tema", "tool-responder_directo"]);

// Códigos de licitación (ej. 1057420-34-LR26) → enlace a su ficha.
// Cubre "[CODIGO]" (sin URL, como suele escribirlo el modelo) y el código suelto.
const CODE = String.raw`\d{1,8}-\d{1,6}-[A-Z][A-Z0-9]{1,3}`;
const BRACKETED_RE = new RegExp(String.raw`\[(${CODE})\](?!\()`, "g");
const BARE_RE = new RegExp(String.raw`(?<![\w/\[-])(${CODE})(?![\w\]-])`, "g");
// Si la IA le pone otra dirección a un código, se cambia por la ficha de MPWatcher
const LINKED_RE = new RegExp(String.raw`\[(${CODE})\]\([^)]*\)`, "g");
// Nombres internos que a veces se le escapan a la IA: "`ver_licitacion`" → "ver licitacion"
const TOOL_RE = new RegExp("`?\\b(" + Object.keys(TOOL_LABELS).filter((t) => t.includes("_")).join("|") + ")\\b`?", "g");
const linkify = (md: string) =>
  md.replace(TOOL_RE, (_, t: string) => t.replace(/_/g, " ").replace("licitacion", "licitación").replace("licitaciónes", "licitaciones")).replace(LINKED_RE, "[$1]").replace(BRACKETED_RE, "[$1](/oportunidades/$1)").replace(BARE_RE, "[$1](/oportunidades/$1)");


function MessageView({ m, onRate }: { m: UIMessage; onRate: (id: string, v: 1 | -1) => void }) {
  const [rated, setRated] = useState<1 | -1 | null>(null);
  if (m.role === "user") {
    const text = m.parts.map((p) => (p.type === "text" ? p.text : "")).join("");
    return <div className="ml-10 rounded-lg rounded-br-sm bg-primary-700 px-3 py-2 text-sm text-white">{text}</div>;
  }
  const blocked = m.parts.some((p) => p.type === "tool-fuera_de_tema");
  const text = blocked ? OUT_OF_SCOPE_TEXT : m.parts.map((p) => (p.type === "text" ? p.text : "")).join("");
  const tools = m.parts.filter((p) => p.type.startsWith("tool-") && !HIDDEN_TOOLS.has(p.type)) as { type: string; state: string }[];
  return (
    <div className="mr-4 space-y-2">
      {tools.length > 0 && (
        <ul className="flex flex-wrap gap-1.5">
          {tools.map((t, i) => {
            const name = t.type.replace(/^tool-/, "");
            const done = t.state === "output-available" || t.state === "output-error";
            return (
              <li key={i} className="badge bg-neutral-100 text-neutral-600">
                {done ? <Check className="size-3 text-success" aria-hidden /> : <Search className="size-3 animate-pulse" aria-hidden />}
                {TOOL_LABELS[name] ?? name}
              </li>
            );
          })}
        </ul>
      )}
      {text && (
        <div className="chat-md rounded-lg rounded-bl-sm bg-surface px-3 py-2 text-sm text-neutral-900 ring-1 ring-border">
          <ReactMarkdown
            remarkPlugins={[remarkGfm]}
            components={{
              a: ({ href = "", children }) =>
                href.startsWith("/") ? (
                  <Link href={href} className="font-medium text-primary-700 underline underline-offset-2">{children}</Link>
                ) : (
                  <a href={href} target="_blank" rel="noopener noreferrer" className="text-primary-700 underline underline-offset-2">{children}</a>
                ),
              table: ({ children }) => <div className="my-2 overflow-x-auto"><table>{children}</table></div>,
            }}
          >
            {linkify(text)}
          </ReactMarkdown>
          <div className="mt-1.5 flex justify-end gap-1 text-muted">
            {([1, -1] as const).map((v) => (
              <button
                key={v}
                type="button"
                aria-label={v === 1 ? "Respuesta útil" : "Respuesta no útil"}
                onClick={() => { setRated(v); onRate(m.id, v); }}
                className={`rounded p-1 hover:bg-neutral-100 ${rated === v ? "text-primary-700" : ""}`}
              >
                {v === 1 ? <ThumbsUp className="size-3.5" /> : <ThumbsDown className="size-3.5" />}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export default function ChatPanel({ threadId, initial, onNew, onClose }: { threadId: string; initial: UIMessage[]; onNew: () => void; onClose: () => void }) {
  const [input, setInput] = useState("");
  const [quota, setQuota] = useState<{ used: number; limit: number }>();
  const endRef = useRef<HTMLDivElement>(null);
  const { messages, sendMessage, status, error, stop } = useChat({
    id: threadId,
    messages: initial,
    transport: new DefaultChatTransport({
      api: "/api/chat",
      // Solo viaja el mensaje nuevo; el servidor lee el historial de la base
      prepareSendMessagesRequest: ({ id, messages: all }) => ({
        body: { id, text: (all.at(-1)?.parts ?? []).map((p) => (p.type === "text" ? p.text : "")).join("") },
      }),
    }),
    onFinish: () => getChatQuota().then(setQuota),
  });
  const busy = status === "submitted" || status === "streaming";

  useEffect(() => { getChatQuota().then(setQuota); }, []);
  useEffect(() => { endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" }); }, [messages, status]);

  const send = (text: string) => {
    const t = text.trim();
    if (!t || busy) return;
    sendMessage({ text: t });
    setInput("");
  };
  // Opciones según lo último que respondió la IA
  const lastMessage = messages.at(-1);
  const cut = !busy && !!(lastMessage?.metadata as { cortada?: boolean } | undefined)?.cortada;
  const next = cut ? [{ corto: "Continuar la respuesta", texto: "Tu respuesta anterior quedó cortada. Escríbela completa." }] : !busy && !error && lastMessage?.role === "assistant"
    ? followUps(
        lastMessage.parts as Parameters<typeof followUps>[0],
        messages.filter((m) => m.role === "user").map((m) => m.parts.map((p) => (p.type === "text" ? p.text : "")).join("")),
      )
    : [];
  const exhausted = quota && quota.limit >= 0 && quota.used >= quota.limit;
  let errorText: string | null = null;
  if (error) {
    try { errorText = JSON.parse(error.message).error; } catch { errorText = "No pude responder. Intenta nuevamente."; }
  }

  return (
    <div className="flex h-full flex-col">
      <header className="flex items-center justify-between gap-2 border-b border-border bg-primary-950 px-4 py-3 text-white">
        <p className="flex items-center gap-2 font-semibold"><Sparkles className="size-4 text-[#e0a526]" aria-hidden /> Asistente MPWatcher</p>
        <div className="flex items-center gap-1">
          <button type="button" onClick={onNew} className="rounded p-1.5 hover:bg-white/10" title="Nueva conversación" aria-label="Nueva conversación">
            <MessageSquarePlus className="size-4" />
          </button>
          <button type="button" onClick={onClose} className="rounded p-1.5 hover:bg-white/10" aria-label="Cerrar asistente"><X className="size-4" /></button>
        </div>
      </header>

      <div className="flex-1 space-y-3 overflow-y-auto bg-neutral-50 p-4" aria-live="polite">
        {!messages.length && (
          <div className="space-y-3">
            <p className="text-sm text-neutral-700">
              Pregúntame por licitaciones, tus oportunidades o el mercado de tu rubro. Conozco tus perfiles de búsqueda y respondo solo sobre tu negocio con el Estado.
            </p>
            <div className="flex flex-col gap-2">
              {SUGERENCIAS.map((s) => (
                <button key={s.corto} type="button" disabled={busy || !!exhausted} onClick={() => send(s.texto)} className="rounded-md border border-border bg-surface px-3 py-2 text-left text-sm text-neutral-800 hover:border-primary-500 hover:bg-primary-50 disabled:opacity-50">
                  {s.texto}
                </button>
              ))}
            </div>
          </div>
        )}
        {messages.map((m) => <MessageView key={m.id} m={m} onRate={rateMessage} />)}
        {next.length > 0 && !exhausted && (
          <div className="mr-4 space-y-1.5">
            <p className="text-xs text-muted">{cut ? "La respuesta quedó incompleta." : "Sigue con esto:"}</p>
            <ul aria-label="Preguntas según esta respuesta" className="flex flex-wrap gap-1.5">
              {next.map((s) => (
                <li key={s.texto} className="max-w-full">
                  <button type="button" title={s.texto} onClick={() => send(s.texto)} className="rounded-2xl border border-primary-500 bg-primary-50 px-3 py-1.5 text-left text-xs text-primary-700 hover:bg-surface">
                    {s.corto}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
        {status === "submitted" && (
          <p className="flex items-center gap-2 text-xs text-muted"><Loader2 className="size-3.5 animate-spin" aria-hidden /> Pensando…</p>
        )}
        {errorText && <p role="alert" className="rounded-md bg-danger-50 px-3 py-2 text-sm text-danger">{errorText}</p>}
        <div ref={endRef} />
      </div>

      <form
        className="border-t border-border bg-surface p-3"
        onSubmit={(e) => { e.preventDefault(); send(input); }}
      >
        {messages.length > 0 && !exhausted && (
          <ul aria-label="Mensajes rápidos" className="mb-2 flex gap-1.5 overflow-x-auto pb-1">
            {SUGERENCIAS.map((s) => (
              <li key={s.corto} className="shrink-0">
                <button type="button" disabled={busy} title={s.texto} onClick={() => send(s.texto)} className="rounded-full border border-border bg-surface px-3 py-1.5 text-xs text-neutral-800 hover:border-primary-500 hover:bg-primary-50 disabled:opacity-50">
                  {s.corto}
                </button>
              </li>
            ))}
          </ul>
        )}
        <div className="flex items-end gap-2">
          <label htmlFor="chat-input" className="sr-only">Escribe tu pregunta</label>
          <textarea
            id="chat-input"
            rows={1}
            maxLength={MAX_CHAT_CHARS}
            value={input}
            disabled={!!exhausted}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(input); } }}
            placeholder={exhausted ? "Sin mensajes disponibles este mes" : "Pregunta sobre licitaciones o tu rubro…"}
            className="input max-h-32 min-h-10 resize-none"
          />
          {busy ? (
            <button type="button" onClick={() => stop()} className="btn-secondary h-10 px-3" aria-label="Detener respuesta"><Square className="size-4" /></button>
          ) : (
            <button type="submit" disabled={!input.trim() || !!exhausted} className="btn-primary h-10 px-3" aria-label="Enviar"><Send className="size-4" /></button>
          )}
        </div>
        <p className="mt-2 flex justify-between gap-2 text-[11px] text-muted">
          <span>La IA puede equivocarse. Verifica en las bases oficiales.</span>
          {quota && quota.limit >= 0 && <span className="tabular shrink-0">{Math.max(0, quota.limit - quota.used)} mensajes restantes este mes</span>}
        </p>
      </form>
    </div>
  );
}

