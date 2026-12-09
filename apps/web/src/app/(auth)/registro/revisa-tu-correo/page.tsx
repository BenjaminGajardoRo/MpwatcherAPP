import Link from "next/link";
import type { Metadata } from "next";
import { cookies } from "next/headers";
import { MailCheck, MousePointerClick, ShieldCheck, Sparkles } from "lucide-react";
import { ResendForm } from "../../resend-form";

export const metadata: Metadata = { title: "Confirma tu correo" };

const STEPS = [
  { icon: MailCheck, title: "Abre el correo de MPWatcher", text: "Asunto: «Confirma tu cuenta en MPWatcher»." },
  { icon: MousePointerClick, title: "Pulsa «Confirmar mi cuenta»", text: "Funciona desde el computador o el celular." },
  { icon: Sparkles, title: "Configura tu primer perfil", text: "En 3 minutos verás tus oportunidades." },
];

export default async function CheckEmailPage() {
  const email = (await cookies()).get("mpw_pending_email")?.value;

  return (
    <div className="card overflow-hidden shadow-sm">
      <div className="bg-gradient-to-b from-primary-50 to-surface px-6 pb-2 pt-8 text-center md:px-8">
        <div className="mx-auto flex size-16 items-center justify-center rounded-full bg-primary-700 text-white shadow-md ring-8 ring-primary-100">
          <MailCheck className="size-8" aria-hidden />
        </div>
        <h1 className="mt-5 font-display text-2xl font-bold text-primary-950">Revisa tu correo</h1>
        <p className="mt-2 text-sm text-neutral-700">
          Te enviamos un enlace para confirmar tu cuenta{email ? " a" : "."}
        </p>
        {email && <p className="mt-1 break-all font-semibold text-neutral-900">{email}</p>}
      </div>

      <div className="space-y-6 p-6 md:p-8">
        <ol className="space-y-3">
          {STEPS.map(({ icon: Icon, title, text }, i) => (
            <li key={title} className="flex gap-3">
              <span className="tabular flex size-7 shrink-0 items-center justify-center rounded-full bg-primary-50 text-sm font-semibold text-primary-800">{i + 1}</span>
              <div>
                <p className="flex items-center gap-1.5 text-sm font-medium text-neutral-900"><Icon className="size-4 text-primary-700" aria-hidden /> {title}</p>
                <p className="text-xs text-muted">{text}</p>
              </div>
            </li>
          ))}
        </ol>

        <div className="flex gap-2">
          <a href="https://mail.google.com/" target="_blank" rel="noopener noreferrer" className="btn-secondary flex-1 text-xs">Abrir Gmail</a>
          <a href="https://outlook.live.com/mail/" target="_blank" rel="noopener noreferrer" className="btn-secondary flex-1 text-xs">Abrir Outlook</a>
        </div>

        <div className="rounded-md bg-neutral-50 p-4">
          <p className="text-sm font-medium text-neutral-900">¿No te llegó?</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-5 text-xs text-muted">
            <li>Puede tardar uno o dos minutos.</li>
            <li>Revisa las carpetas de spam, promociones o notificaciones.</li>
            <li>Verifica que el correo esté bien escrito.</li>
          </ul>
          <div className="mt-3"><ResendForm askEmail={!email} /></div>
        </div>

        <p className="text-center text-sm text-neutral-700">
          ¿Te equivocaste de correo? <Link href="/registro" className="font-medium text-primary-700 hover:underline">Regístrate de nuevo</Link>
          {" · "}
          <Link href="/ingresar" className="font-medium text-primary-700 hover:underline">Ingresar</Link>
        </p>
        <p className="flex items-center justify-center gap-1.5 text-xs text-muted">
          <ShieldCheck className="size-3.5" aria-hidden /> El enlace es personal y vence en 24 horas.
        </p>
      </div>
    </div>
  );
}
