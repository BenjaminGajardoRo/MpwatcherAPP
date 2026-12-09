import Link from "next/link";
import type { Metadata } from "next";
import { PAID_PLANS } from "@/lib/plans";
import { LoginForm } from "../login-form";

export const metadata: Metadata = { title: "Ingresar" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string; error?: string }> }) {
  const { next, error } = await searchParams;
  const plan = Object.keys(PAID_PLANS).find((p) => next === `/contratar/${p}`);
  return (
    <div className="card p-6 shadow-sm md:p-8">
      <h1 className="font-display text-2xl font-bold text-primary-950">Ingresar</h1>
      <p className="mt-1 text-sm text-muted">Accede a tu panel de oportunidades.</p>
      {error && (
        <p role="alert" className="mt-4 rounded-md bg-danger-50 p-3 text-sm text-danger">
          El enlace no es válido o expiró. Intenta nuevamente.
        </p>
      )}
      <div className="mt-6">
        <LoginForm next={next} />
      </div>
      <p className="mt-6 text-center text-sm text-neutral-700">
        ¿No tienes cuenta?{" "}
        <Link href={plan ? `/registro?plan=${plan}` : "/registro"} className="font-medium text-primary-700 underline-offset-2 hover:underline">Prueba 7 días gratis</Link>
      </p>
    </div>
  );
}
