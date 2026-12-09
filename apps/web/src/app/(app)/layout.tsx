import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { Lock } from "lucide-react";
import { PLAN_NAMES } from "@/lib/plans";
import { formatDate } from "@/lib/format";
import { Logo } from "@/components/logo";
import { createClient, getSession } from "@/lib/supabase/server";
import Link from "next/link";
import { AppNav } from "./app-nav";
import { LEGAL } from "@/lib/legal";
import { ChatWidget } from "@/components/chat/chat-widget";
import { LegalUpdateBanner } from "@/components/legal-update-banner";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const supabase = await createClient();
  const [{ user, org, plan, trialEndsAt }, { data: unread }, { data: accepted }, h] = await Promise.all([
    getSession(),
    supabase.rpc("unread_insights"),
    supabase.from("legal_acceptances").select("document, version").in("document", ["terminos", "privacidad"]),
    headers(),
  ]);
  // Sin plan vigente (prueba vencida o plan terminado) solo se puede entrar a Mi cuenta para contratar
  const path = h.get("x-mpw-path") ?? "";
  const blocked = plan === "free" && !path.startsWith("/cuenta");
  const trialDays = trialEndsAt ? Math.max(0, Math.ceil((new Date(trialEndsAt).getTime() - Date.now()) / 86400_000)) : null;
  // Documentos cuya versión vigente aún no acepta el usuario
  const pendingLegal = (["terminos", "privacidad"] as const).filter(
    (d) => !(accepted ?? []).some((a) => a.document === d && a.version === LEGAL[d].version),
  );
  if (!user) redirect("/ingresar");

  const name = (user.user_metadata?.full_name as string | undefined) ?? user.email ?? "";
  return (
    <div className="min-h-dvh md:grid md:grid-cols-[240px_1fr]">
      <aside className="border-b border-border bg-primary-950 text-primary-100 md:sticky md:top-0 md:h-dvh md:border-b-0">
        <div className="flex h-full flex-col">
          <div className="flex items-center justify-between px-5 py-4 md:py-6">
            <Logo href="/panel" inverted />
            <form action="/auth/salir" method="post" className="md:hidden">
              <button className="rounded-md px-2 py-1.5 text-sm text-primary-100 hover:bg-white/10">Cerrar sesión</button>
            </form>
          </div>
          <AppNav unread={(unread as number | null) ?? 0} />
          <div className="mt-auto hidden border-t border-white/10 p-4 md:block">
            <p className="truncate text-sm font-medium text-white">{name}</p>
            <p className="truncate text-xs text-primary-100/70">{org?.razon_social ?? "Mi empresa"}</p>
            <p className="mt-2">
              <span className={`badge ${plan === "free" ? "bg-white/10 text-primary-100" : "bg-[#e0a526] text-primary-950"}`}>
                {plan === "free" ? "Sin plan vigente" : `Plan ${PLAN_NAMES[plan]}${trialDays !== null ? " · prueba" : ""}`}
              </span>
            </p>
            <form action="/auth/salir" method="post" className="mt-3">
              <button className="text-xs text-primary-100/80 underline-offset-2 hover:text-white hover:underline">Cerrar sesión</button>
            </form>
            <nav aria-label="Legal" className="mt-4 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-primary-100/60">
              {Object.values(LEGAL).map((d) => (
                <Link key={d.href} href={d.href} className="hover:text-white hover:underline">{d.titulo}</Link>
              ))}
            </nav>
          </div>
        </div>
      </aside>
      <main className="min-w-0 bg-background">
        <LegalUpdateBanner pending={[...pendingLegal]} />
        {trialDays !== null && !blocked && (
          <p role="status" className="border-b border-border bg-primary-50 px-4 py-2 text-center text-sm text-primary-900">
            Prueba gratis del plan {PLAN_NAMES[plan]}: {trialDays <= 1 ? "termina hoy" : `te quedan ${trialDays} días`} ({formatDate(trialEndsAt)}).{" "}
            <Link href="/cuenta/plan" className="font-medium underline underline-offset-2">Contratar ahora</Link>
          </p>
        )}
        <div className="mx-auto max-w-5xl px-4 py-6 md:px-8 md:py-10">
          {blocked ? (
            <section className="card mx-auto max-w-lg p-6 text-center md:p-8">
              <Lock className="mx-auto size-8 text-primary-700" aria-hidden />
              <h1 className="mt-3 font-display text-xl font-bold text-primary-950">Tu prueba gratis terminó</h1>
              <p className="mt-2 text-sm text-neutral-700">
                Para seguir viendo tus oportunidades, el panel y el asistente, contrata un plan. Tus perfiles y licitaciones seguidas se conservan.
              </p>
              <Link href="/cuenta/plan" className="btn-primary mt-5">Ver planes</Link>
            </section>
          ) : children}
        </div>
        <nav aria-label="Legal" className="flex flex-wrap gap-x-4 gap-y-1 px-4 pb-24 text-xs text-muted md:hidden">
          {Object.values(LEGAL).map((d) => <Link key={d.href} href={d.href} className="hover:underline">{d.titulo}</Link>)}
        </nav>
      </main>
      {!blocked && plan !== "free" && <ChatWidget />}
    </div>
  );
}
