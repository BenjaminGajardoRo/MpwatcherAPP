import Link from "next/link";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { ArrowRight, BellRing, Check, Search, SlidersHorizontal } from "lucide-react";
import { cookies } from "next/headers";
import { isPaidPlan, PAID_PLANS, PLAN_COOKIE } from "@/lib/plans";
import { safePath } from "@/lib/safe-redirect";
import { getSession } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Cuenta confirmada" };

const NEXT_STEPS = [
  { icon: Search, title: "Busca tu empresa", text: "Por nombre o RUT: te proponemos rubros y palabras clave." },
  { icon: SlidersHorizontal, title: "Ajusta tu perfil", text: "Regiones, montos y tipo de licitación." },
  { icon: BellRing, title: "Recibe oportunidades", text: "Las que calzan contigo, con resumen de IA." },
];

export default async function ConfirmedPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const { user, org } = await getSession();
  if (!user) redirect("/ingresar");
  const { next: rawNext } = await searchParams;
  const next = safePath(rawNext, "/perfiles/nuevo");
  const chosen = (await cookies()).get(PLAN_COOKIE)?.value;
  const plan = isPaidPlan(chosen) ? chosen : null;
  const firstName = ((user.user_metadata?.full_name as string | undefined) ?? "").split(" ")[0];

  return (
    <div className="card overflow-hidden shadow-sm">
      <div className="bg-gradient-to-b from-success-50 to-surface px-6 pb-2 pt-8 text-center md:px-8">
        <div className="mx-auto flex size-16 items-center justify-center rounded-full bg-success text-white shadow-md ring-8 ring-success-50">
          <Check className="size-9" strokeWidth={3} aria-hidden />
        </div>
        <h1 className="mt-5 font-display text-2xl font-bold text-primary-950">¡Cuenta confirmada{firstName ? `, ${firstName}` : ""}!</h1>
        <p className="mt-2 text-sm text-neutral-700">
          Bienvenido a MPWatcher{org?.razon_social ? <> · <span className="font-medium">{org.razon_social}</span></> : ""}. Ya puedes empezar a recibir oportunidades.
        </p>
      </div>

      <div className="space-y-6 p-6 md:p-8">
        <div>
          <p className="mb-3 text-xs font-semibold uppercase tracking-wide text-muted">Próximos pasos · 3 minutos</p>
          <ol className="space-y-3">
            {NEXT_STEPS.map(({ icon: Icon, title, text }, i) => (
              <li key={title} className="flex gap-3">
                <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary-50 text-primary-700">
                  <Icon className="size-4" aria-hidden />
                </span>
                <div>
                  <p className="text-sm font-medium text-neutral-900"><span className="tabular text-muted">{i + 1}.</span> {title}</p>
                  <p className="text-xs text-muted">{text}</p>
                </div>
              </li>
            ))}
          </ol>
        </div>
        {plan && <a href={`/contratar/${plan}`} className="btn-primary w-full py-3 text-base">Continuar con el plan {PAID_PLANS[plan]}</a>}
        <Link href={next} className={`${plan ? "btn-secondary" : "btn-primary"} w-full py-3 text-base`}>
          Configurar mi primer perfil <ArrowRight className="size-4" aria-hidden />
        </Link>
        <p className="text-center text-sm">
          <Link href="/panel" className="text-primary-700 hover:underline">Ir al panel</Link>
        </p>
      </div>
    </div>
  );
}
