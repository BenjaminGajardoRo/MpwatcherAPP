import Link from "next/link";
import type { Metadata } from "next";
import { isPaidPlan, PAID_PLANS } from "@/lib/plans";
import { SignupForm } from "../signup-form";

export const metadata: Metadata = { title: "Crear cuenta" };

export default async function SignupPage({ searchParams }: { searchParams: Promise<{ plan?: string }> }) {
  const { plan: raw } = await searchParams;
  const plan = isPaidPlan(raw) ? raw : null;
  return (
    <div className="card p-6 shadow-sm md:p-8">
      <h1 className="font-display text-2xl font-bold text-primary-950">{plan ? `Crea tu cuenta para contratar ${PAID_PLANS[plan]}` : "Prueba MPWatcher 7 días gratis"}</h1>
      <p className="mt-1 text-sm text-muted">{plan ? "Primero crea tu cuenta. Después pagas con Mercado Pago." : "Sin tarjeta de crédito: 7 días del plan Base. Configura tus alertas en menos de 3 minutos."}</p>
      <div className="mt-6">
        <SignupForm />
      </div>
      <p className="mt-6 text-center text-sm text-neutral-700">
        ¿Ya tienes cuenta?{" "}
        <Link href={plan ? `/ingresar?next=/contratar/${plan}` : "/ingresar"} className="font-medium text-primary-700 underline-offset-2 hover:underline">Ingresar</Link>
      </p>
    </div>
  );
}
