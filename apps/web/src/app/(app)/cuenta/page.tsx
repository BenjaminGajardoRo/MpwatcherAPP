import Link from "next/link";
import type { Metadata } from "next";
import { Download, FileText } from "lucide-react";
import { createClient, getSession } from "@/lib/supabase/server";
import { formatDateTime } from "@/lib/format";
import { formatRut } from "@/lib/rut";
import { LEGAL } from "@/lib/legal";
import { BUSINESS } from "@/lib/business";
import { AnalyticsToggle, DeleteAccountForm } from "./account-controls";
import { PushToggle } from "@/components/push-toggle";
import { MemoryManager, type MemoryItem } from "./memory-manager";
import { ApiKeys, type ApiKey } from "./api-keys";
import { PLAN_NAMES } from "@/lib/plans";
import { formatDate } from "@/lib/format";

export const metadata: Metadata = { title: "Mi cuenta" };


export default async function AccountPage() {
  const supabase = await createClient();
  const [{ user, org, plan, trialEndsAt }, { data: profile }, { data: acceptances }, { data: memory }, { data: keys }] = await Promise.all([
    getSession(),
    supabase.from("profiles").select("full_name, analytics_opt_out, created_at").maybeSingle(),
    supabase.from("legal_acceptances").select("document, version, accepted_at").order("accepted_at", { ascending: false }),
    supabase.from("org_memory").select("id, fact, source, created_at").eq("active", true).order("created_at", { ascending: false }),
    supabase.from("api_keys").select("id, name, prefix, last_used_at, created_at").is("revoked_at", null).order("created_at", { ascending: false }),
  ]);

  const Section = ({ title, children }: { title: string; children: React.ReactNode }) => (
    <section className="card p-5 md:p-6">
      <h2 className="mb-4 font-semibold text-neutral-900">{title}</h2>
      {children}
    </section>
  );

  return (
    <>
      <h1 className="font-display text-2xl font-bold text-primary-950 md:text-3xl">Mi cuenta</h1>
      <p className="mt-1 text-sm text-muted">Tus datos, tu privacidad y tu suscripción.</p>

      <div className="mt-8 space-y-6">
        <Section title="Datos de la cuenta">
          <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-[180px_1fr]">
            <dt className="text-muted">Nombre</dt><dd>{profile?.full_name ?? "—"}</dd>
            <dt className="text-muted">Correo</dt><dd>{user?.email}</dd>
            <dt className="text-muted">Empresa</dt><dd>{org?.razon_social ?? "—"}</dd>
            <dt className="text-muted">RUT empresa</dt><dd className="tabular">{org?.rut ? formatRut(org.rut) : "—"}</dd>
            <dt className="text-muted">Cuenta creada</dt><dd className="tabular">{formatDateTime(profile?.created_at)}</dd>
          </dl>
          <p className="mt-4 text-xs text-muted">
            Para corregir datos de tu empresa, búscala de nuevo al crear o editar un perfil. Para otros cambios, escríbenos a {BUSINESS.emailContacto}.
          </p>
        </Section>

        <Section title="Plan">
          <p className="text-sm">
            Plan actual: <strong>{PLAN_NAMES[plan] ?? plan}</strong>{trialEndsAt && plan !== "free" && <> (prueba gratis hasta el {formatDate(trialEndsAt)})</>}
          </p>
          <p className="mt-2 text-sm text-muted">
            <Link href="/cuenta/plan" className="btn-secondary mb-3">Ver planes y pagos</Link><br />
            {plan === "free"
              ? "No tienes un plan vigente: contrata uno para volver a usar el panel y el asistente."
              : "Puedes cancelar tu suscripción en cualquier momento; mantendrás el plan hasta el fin del período pagado."}{" "}
            Revisa la <Link href={LEGAL.reembolsos.href} className="text-primary-700 underline underline-offset-2">política de cancelación y reembolsos</Link>.
          </p>
        </Section>

        <Section title="Lo que MPWatcher sabe de tu empresa">
          <p className="mb-4 text-sm text-muted">
            El asistente usa estas preferencias para buscar y recomendar. Puedes agregarlas aquí o pedírselo en el chat («recuerda que…»), y borrarlas cuando quieras.
          </p>
          <MemoryManager initial={(memory ?? []) as MemoryItem[]} />
        </Section>

        <Section title="Notificaciones">
          <PushToggle />
          <p className="mt-3 text-xs text-muted">
            Te avisamos cuando una licitación que sigues cambia de estado o se adjudica, y con tu resumen diario.
          </p>
        </Section>

        <Section title="Privacidad y tus datos">
          <div className="space-y-5">
            <AnalyticsToggle optedOut={profile?.analytics_opt_out ?? false} />
            <div className="flex flex-wrap items-center gap-3 border-t border-border pt-5">
              <a href="/cuenta/exportar" className="btn-secondary" download>
                <Download className="size-4" aria-hidden /> Descargar mis datos (JSON)
              </a>
              <p className="text-xs text-muted">Incluye tu cuenta, empresa, perfiles, seguimiento, preferencias y aceptaciones legales.</p>
            </div>
            <p className="text-xs text-muted">
              Para ejercer otros derechos (rectificación, oposición, bloqueo) escribe a {BUSINESS.emailPrivacidad}. Más
              información en la <Link href={LEGAL.privacidad.href} className="text-primary-700 underline underline-offset-2">Política de privacidad</Link>.
            </p>
          </div>
        </Section>

        <Section title="API y conexión con asistentes (MCP)">
          <ApiKeys keys={(keys ?? []) as ApiKey[]} enabled={plan === "team"} endpoint={`${process.env.NEXT_PUBLIC_SUPABASE_URL}/functions/v1/mcp`} />
        </Section>

        <Section title="Documentos aceptados">
          {acceptances?.length ? (
            <ul className="divide-y divide-border text-sm">
              {acceptances.map((a) => {
                const doc = LEGAL[a.document as keyof typeof LEGAL];
                const outdated = doc && doc.version !== a.version;
                return (
                  <li key={`${a.document}-${a.version}`} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                    <span className="flex items-center gap-2">
                      <FileText className="size-4 text-muted" aria-hidden />
                      {doc ? <Link href={doc.href} className="text-primary-700 hover:underline">{doc.titulo}</Link> : a.document}
                      <span className="text-muted">v{a.version}</span>
                      {outdated && <span className="badge bg-warning-50 text-warning">Hay una versión nueva ({doc.version})</span>}
                    </span>
                    <span className="tabular text-xs text-muted">Aceptado el {formatDateTime(a.accepted_at)}</span>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="text-sm text-muted">
              Tu cuenta se creó antes del registro de aceptaciones. Al usar el servicio aplican los{" "}
              <Link href={LEGAL.terminos.href} className="text-primary-700 underline underline-offset-2">Términos y condiciones</Link> vigentes.
            </p>
          )}
        </Section>

        <Section title="Eliminar cuenta">
          <p className="mb-4 text-sm text-muted">
            Elimina tu cuenta y todos sus datos de forma permanente. Si tienes un plan pagado, su renovación se cancela antes de eliminar la cuenta.
          </p>
          <DeleteAccountForm />
        </Section>
      </div>
    </>
  );
}
