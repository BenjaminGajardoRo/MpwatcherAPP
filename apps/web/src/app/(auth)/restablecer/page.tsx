import type { Metadata } from "next";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getSession } from "@/lib/supabase/server";
import { ResetPasswordForm } from "../password-forms";

export const metadata: Metadata = { title: "Nueva contraseña" };

export default async function ResetPage() {
  const { user } = await getSession();
  if (!user || !(await cookies()).get("mpw_recovery")) redirect("/recuperar");
  return (
    <div className="card p-6 shadow-sm md:p-8">
      <h1 className="font-display text-2xl font-bold text-primary-950">Crea tu contraseña nueva</h1>
      <p className="mt-1 text-sm text-muted">Al guardarla se cerrarán tus otras sesiones abiertas.</p>
      <div className="mt-6"><ResetPasswordForm /></div>
    </div>
  );
}
