"use client";

import { useEffect, useState } from "react";
import { BellOff, BellRing, Loader2 } from "lucide-react";
import { createClient } from "@/lib/supabase/client";

const b64ToUint8 = (b64: string) => {
  const pad = "=".repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
};

type State = "loading" | "unsupported" | "denied" | "off" | "on";

/** Activa o desactiva las notificaciones push en este navegador. */
export function PushToggle() {
  const [state, setState] = useState<State>("loading");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  useEffect(() => {
    (async () => {
      if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return setState("unsupported");
      if (Notification.permission === "denied") return setState("denied");
      const reg = await navigator.serviceWorker.getRegistration("/sw.js");
      const sub = await reg?.pushManager.getSubscription();
      setState(sub ? "on" : "off");
    })().catch(() => setState("unsupported"));
  }, []);

  const enable = async () => {
    setBusy(true);
    setError(undefined);
    try {
      const permission = await Notification.requestPermission();
      if (permission !== "granted") { setState(permission === "denied" ? "denied" : "off"); return; }
      const reg = await navigator.serviceWorker.register("/sw.js");
      await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: b64ToUint8(process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY!),
      });
      const json = sub.toJSON();
      const db = createClient();
      const { data: { user } } = await db.auth.getUser();
      const { error: e } = await db.from("push_subscriptions").upsert(
        { user_id: user!.id, endpoint: json.endpoint!, p256dh: json.keys!.p256dh, auth: json.keys!.auth },
        { onConflict: "endpoint" },
      );
      if (e) throw e;
      setState("on");
    } catch {
      setError("No pudimos activar las notificaciones en este navegador.");
    } finally {
      setBusy(false);
    }
  };

  const disable = async () => {
    setBusy(true);
    try {
      const reg = await navigator.serviceWorker.getRegistration("/sw.js");
      const sub = await reg?.pushManager.getSubscription();
      if (sub) {
        await createClient().from("push_subscriptions").delete().eq("endpoint", sub.endpoint);
        await sub.unsubscribe();
      }
      setState("off");
    } finally {
      setBusy(false);
    }
  };

  if (state === "loading") return <p className="text-sm text-muted">Revisando notificaciones…</p>;
  if (state === "unsupported") {
    return <p className="text-sm text-muted">Este navegador no admite notificaciones push. En iPhone, agrega MPWatcher a la pantalla de inicio primero.</p>;
  }
  if (state === "denied") {
    return <p className="text-sm text-warning">Bloqueaste las notificaciones para este sitio. Actívalas desde la configuración del navegador (ícono del candado junto a la dirección).</p>;
  }
  return (
    <div className="space-y-2">
      {state === "on" ? (
        <div className="flex flex-wrap items-center gap-3">
          <span className="flex items-center gap-2 text-sm text-success"><BellRing className="size-4" aria-hidden /> Notificaciones activas en este navegador</span>
          <button type="button" className="btn-ghost px-3 py-1.5 text-neutral-600" onClick={disable} disabled={busy}>
            {busy ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <BellOff className="size-4" aria-hidden />} Desactivar
          </button>
        </div>
      ) : (
        <button type="button" className="btn-primary" onClick={enable} disabled={busy}>
          {busy ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <BellRing className="size-4" aria-hidden />} Activar notificaciones en este navegador
        </button>
      )}
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
    </div>
  );
}
