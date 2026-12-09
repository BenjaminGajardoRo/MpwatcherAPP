import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { createServerClient } from "@supabase/ssr";
import { createClient as createSupabaseClient } from "@supabase/supabase-js";

/** Cliente con la sesión del usuario (respeta RLS). */
export async function createClient() {
  const cookieStore = await cookies();
  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      cookies: {
        getAll: () => cookieStore.getAll(),
        setAll: (toSet) => {
          try {
            toSet.forEach(({ name, value, options }) => cookieStore.set(name, value, options));
          } catch {
            // llamado desde un Server Component: el middleware refresca la sesión
          }
        },
      },
    },
  );
}

/** Cliente con la secret key. Solo para operaciones de sistema; nunca exponer. */
export function createAdminClient() {
  return createSupabaseClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

// Solo para mostrar: los límites los aplica la base (org_plan_code)
const planVigente = (s: { status: string; current_period_end: string | null; trial_ends_at?: string | null }) => {
  if (s.status === "trialing") return !s.trial_ends_at || new Date(s.trial_ends_at).getTime() >= Date.now();
  if (!s.current_period_end) return s.status === "active" || s.status === "trialing";
  return new Date(s.current_period_end).getTime() + (s.status === "canceled" ? 0 : 3 * 86400_000) >= Date.now();
};

export type SessionUser = { id: string; email?: string; user_metadata: Record<string, unknown> };

/**
 * Usuario actual + organización activa (la primera de la que es miembro).
 * - `getClaims()` verifica el JWT localmente (ES256 + JWKS en caché): sin ida y vuelta a Auth.
 * - `cache()` comparte el resultado entre layout y página dentro de la misma petición.
 */
export const getSession = cache(async () => {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const claims = data?.claims;
  const user: SessionUser | null = claims
    ? { id: claims.sub, email: claims.email, user_metadata: (claims.user_metadata ?? {}) as Record<string, unknown> }
    : null;
  if (!user) return { supabase, user: null, org: null, plan: "free" as const, trialEndsAt: null };
  // Organización y plan en una sola consulta
  const { data: membership } = await supabase
    .from("memberships")
    .select("role, organizations(id, razon_social, rut, region, subscriptions(plan_code, status, current_period_end, trial_ends_at))")
    .eq("user_id", user.id)
    .order("created_at") // misma regla que my_org_id() en la base
    .limit(1)
    .maybeSingle();
  const org = membership?.organizations as unknown as
    | { id: string; razon_social: string | null; rut: string | null; region: string | null; subscriptions: { plan_code: string; status: string; current_period_end: string | null; trial_ends_at: string | null } | null }
    | null;
  return {
    supabase,
    user,
    org: org ? { id: org.id, razon_social: org.razon_social, rut: org.rut, region: org.region } : null,
    plan: (org?.subscriptions && planVigente(org.subscriptions) ? org.subscriptions.plan_code : "free") as "free" | "pro" | "team",
    // Fin de la prueba gratis, solo mientras está en prueba
    trialEndsAt: org?.subscriptions?.status === "trialing" ? org.subscriptions.trial_ends_at : null,
  };
});
