"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { cancelRemote, closeLink } from "@/lib/billing";
import { paymentsEnabled } from "@/lib/mercadopago";
import { createAdminClient, createClient, getSession } from "@/lib/supabase/server";

export async function setAnalyticsOptOut(optOut: boolean) {
  const { supabase, user } = await getSession();
  if (!user) return;
  await supabase.from("profiles").update({ analytics_opt_out: optOut }).eq("id", user.id);
  revalidatePath("/cuenta");
}

export type DeleteState = { error?: string };

/** Derecho de supresión: elimina la cuenta y, si es el único miembro, su organización con todos sus datos. */
export async function deleteAccount(_: DeleteState, formData: FormData): Promise<DeleteState> {
  if (String(formData.get("confirm")).trim().toUpperCase() !== "ELIMINAR") {
    return { error: "Escribe ELIMINAR para confirmar." };
  }
  const { user } = await getSession();
  if (!user) return { error: "Tu sesión expiró. Vuelve a ingresar." };

  const admin = createAdminClient();
  const { data: memberships } = await admin.from("memberships").select("org_id, role").eq("user_id", user.id);
  for (const m of memberships ?? []) {
    const { count } = await admin.from("memberships").select("user_id", { count: "exact", head: true }).eq("org_id", m.org_id);
    if ((count ?? 0) <= 1) {
      // Antes de borrar, se detienen los cobros: si no se puede confirmar, no se elimina nada
      const { data: open, error: openError } = await admin.from("billing_checkouts").select("provider_sub_id, provider_plan_id").eq("org_id", m.org_id)
        .eq("kind", "subscription").in("status", ["pending", "authorized", "paused"]);
      try {
        if (openError) throw new Error(openError.message);
        if (open?.length && !paymentsEnabled()) throw new Error("pagos sin configurar");
        for (const c of open ?? []) {
          if (c.provider_sub_id) await cancelRemote(c.provider_sub_id);
          else if (c.provider_plan_id && !(await closeLink(c.provider_plan_id))) throw new Error("pago en proceso");
        }
      } catch {
        return { error: "No pudimos cancelar tu suscripción en Mercado Pago, así que no eliminamos la cuenta. Intenta de nuevo o escríbenos." };
      }
      // Único miembro: se elimina la organización y en cascada perfiles, coincidencias y uso
      await admin.from("organizations").delete().eq("id", m.org_id);
    } else if (m.role === "owner") {
      return { error: "Eres el dueño de una organización con más miembros. Transfiere la propiedad antes de eliminar tu cuenta." };
    }
  }
  // La analítica queda anonimizada (user_id → null por la clave foránea)
  const { error } = await admin.auth.admin.deleteUser(user.id);
  if (error) return { error: "No pudimos eliminar la cuenta. Escríbenos para ayudarte." };

  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/?cuenta=eliminada");
}
