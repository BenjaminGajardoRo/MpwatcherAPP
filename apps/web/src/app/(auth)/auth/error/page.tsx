import Link from "next/link";
import type { Metadata } from "next";
import { Clock, LinkIcon, MonitorSmartphone } from "lucide-react";
import { ResendForm } from "../../resend-form";

export const metadata: Metadata = { title: "No pudimos confirmar tu cuenta" };

const REASONS = {
  vencido: {
    icon: Clock,
    title: "El enlace venció o ya fue usado",
    text: "Los enlaces de confirmación duran 24 horas y sirven una sola vez. Pide uno nuevo y úsalo en cuanto llegue.",
  },
  "otro-navegador": {
    icon: MonitorSmartphone,
    title: "El enlace se abrió en otro navegador",
    text: "Este enlace antiguo solo funciona en el navegador donde te registraste. Pide uno nuevo: los nuevos funcionan desde cualquier dispositivo.",
  },
  invalido: {
    icon: LinkIcon,
    title: "El enlace no es válido",
    text: "Puede que se haya copiado incompleto. Pide un enlace nuevo o, si ya confirmaste tu cuenta, simplemente ingresa.",
  },
} as const;

export default async function AuthErrorPage({ searchParams }: { searchParams: Promise<{ motivo?: string }> }) {
  const { motivo } = await searchParams;
  const r = REASONS[(motivo ?? "invalido") as keyof typeof REASONS] ?? REASONS.invalido;
  const Icon = r.icon;

  return (
    <div className="card overflow-hidden shadow-sm">
      <div className="bg-gradient-to-b from-warning-50 to-surface px-6 pb-2 pt-8 text-center md:px-8">
        <div className="mx-auto flex size-16 items-center justify-center rounded-full bg-warning text-white shadow-md ring-8 ring-warning-50">
          <Icon className="size-8" aria-hidden />
        </div>
        <h1 className="mt-5 font-display text-2xl font-bold text-primary-950">{r.title}</h1>
        <p className="mx-auto mt-2 max-w-sm text-sm text-neutral-700">{r.text}</p>
      </div>
      <div className="space-y-5 p-6 md:p-8">
        <ResendForm askEmail label="Enviarme un enlace nuevo" />
        <div className="flex items-center gap-3 text-xs text-muted">
          <span className="h-px flex-1 bg-border" /> ¿Ya confirmaste tu cuenta? <span className="h-px flex-1 bg-border" />
        </div>
        <Link href="/ingresar" className="btn-primary w-full">Ingresar</Link>
      </div>
    </div>
  );
}
