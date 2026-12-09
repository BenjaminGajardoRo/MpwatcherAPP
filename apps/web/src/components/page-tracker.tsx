"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";

/** Registra vistas de página sin cookies ni almacenamiento local. Respeta GPC y Do Not Track. */
export function PageTracker() {
  const path = usePathname();
  const first = useRef(true);

  useEffect(() => {
    const nav = navigator as Navigator & { globalPrivacyControl?: boolean };
    if (nav.globalPrivacyControl || nav.doNotTrack === "1") return;
    const payload = JSON.stringify({ p: path, r: first.current ? document.referrer : "" });
    first.current = false;
    try {
      if (!navigator.sendBeacon?.("/api/e", new Blob([payload], { type: "application/json" }))) {
        fetch("/api/e", { method: "POST", body: payload, keepalive: true, headers: { "Content-Type": "application/json" } }).catch(() => {});
      }
    } catch {
      /* la analítica nunca debe romper la página */
    }
  }, [path]);

  return null;
}
