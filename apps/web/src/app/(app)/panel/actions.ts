"use server";

import { revalidatePath } from "next/cache";
import { createClient, getSession } from "@/lib/supabase/server";
import { track } from "@/lib/analytics";

const STATUSES = ["seen", "saved", "dismissed", "new"] as const;
export type TenderStatus = (typeof STATUSES)[number];

/** Cambia el estado de una licitación para toda la organización (todas sus coincidencias). */
export async function setTenderStatus(codigo: string, status: TenderStatus): Promise<{ error?: string }> {
  if (!STATUSES.includes(status)) return { error: "Estado inválido." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_tender_status", { p_codigo: codigo, p_status: status });
  if (error) {
    return {
      error: error.message.includes("PLAN_LIMIT:saved")
        ? "Llegaste al máximo de licitaciones en seguimiento de tu plan. Quita alguna o cambia de plan."
        : "No pudimos actualizar la licitación. Intenta nuevamente.",
    };
  }
  revalidatePath("/panel");
  revalidatePath("/perfiles");
  track("tender_status", { userId: (await getSession()).user?.id, props: { status } });
  return {};
}
