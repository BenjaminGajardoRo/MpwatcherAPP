"use client";

import { useState } from "react";
import dynamic from "next/dynamic";
import type { UIMessage } from "ai";
import { Loader2, Sparkles } from "lucide-react";
import { getLatestThread } from "./actions";

const Spinner = () => <div className="flex h-full items-center justify-center"><Loader2 className="size-5 animate-spin text-muted" aria-label="Cargando" /></div>;
const ChatPanel = dynamic(() => import("./chat-panel"), { ssr: false, loading: Spinner });

const newId = () => crypto.randomUUID();

/** Botón flotante + panel del asistente. Carga la última conversación al abrir. */
export function ChatWidget() {
  const [open, setOpen] = useState(false);
  const [thread, setThread] = useState<{ id: string; messages: UIMessage[] } | null>(null);
  const [loading, setLoading] = useState(false);

  const openChat = async () => {
    setOpen(true);
    if (thread) return;
    setLoading(true);
    const last = await getLatestThread().catch(() => null);
    setThread(last ?? { id: newId(), messages: [] });
    setLoading(false);
  };

  return (
    <>
      {!open && (
        <button
          type="button"
          onClick={openChat}
          className="fixed bottom-5 right-5 z-40 flex items-center gap-2 rounded-full bg-primary-700 px-4 py-3 text-sm font-medium text-white shadow-lg hover:bg-primary-800"
        >
          <Sparkles className="size-4 text-[#e0a526]" aria-hidden /> Pregúntale a MPWatcher
        </button>
      )}
      {open && (
        <div
          role="dialog"
          aria-label="Asistente MPWatcher"
          className="fixed inset-0 z-50 overflow-hidden bg-surface shadow-2xl sm:inset-auto sm:bottom-5 sm:right-5 sm:h-[min(640px,calc(100dvh-2.5rem))] sm:w-[420px] sm:rounded-xl sm:ring-1 sm:ring-border"
        >
          {loading || !thread ? (
            <div className="flex h-full items-center justify-center"><Loader2 className="size-5 animate-spin text-muted" aria-label="Cargando" /></div>
          ) : (
            <ChatPanel
              key={thread.id}
              threadId={thread.id}
              initial={thread.messages}
              onNew={() => setThread({ id: newId(), messages: [] })}
              onClose={() => setOpen(false)}
            />
          )}
        </div>
      )}
    </>
  );
}
