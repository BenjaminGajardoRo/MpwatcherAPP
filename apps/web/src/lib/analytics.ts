import "server-only";
import { after } from "next/server";
import { createAdminClient } from "@/lib/supabase/server";

/**
 * Analítica propia y respetuosa de la privacidad:
 * - sin cookies ni almacenamiento en el navegador, sin IP ni huella del dispositivo
 * - respeta Global Privacy Control / Do Not Track y la exclusión voluntaria del usuario
 * - se registra después de responder (no agrega latencia)
 */
export type AnalyticsEvent = "pageview" | "signup" | "profile_saved" | "tender_status" | "company_lookup" | "data_export" | "bases_analysis" | "chat_message";

export function privacySignal(headers: Headers) {
  return headers.get("sec-gpc") === "1" || headers.get("dnt") === "1";
}

export function track(event: AnalyticsEvent, opts: { userId?: string | null; path?: string; referrer?: string | null; props?: Record<string, unknown> } = {}) {
  after(async () => {
    try {
      const db = createAdminClient();
      if (opts.userId) {
        const { data } = await db.from("profiles").select("analytics_opt_out").eq("id", opts.userId).maybeSingle();
        if (data?.analytics_opt_out) return;
      }
      await db.from("analytics_events").insert({
        event,
        path: opts.path ?? null,
        referrer: opts.referrer ?? null,
        user_id: opts.userId ?? null,
        props: opts.props ?? {},
      });
    } catch (e) {
      console.error("analytics", e);
    }
  });
}
