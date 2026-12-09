import Link from "next/link";
import { revalidatePath } from "next/cache";
import { FileText } from "lucide-react";
import { getSession } from "@/lib/supabase/server";
import { LEGAL } from "@/lib/legal";

async function acceptCurrent() {
  "use server";
  const { supabase, user } = await getSession();
  if (!user) return;
  await supabase.from("legal_acceptances").upsert(
    [
      { user_id: user.id, document: "terminos", version: LEGAL.terminos.version },
      { user_id: user.id, document: "privacidad", version: LEGAL.privacidad.version },
    ],
    { onConflict: "user_id,document,version", ignoreDuplicates: true },
  );
  revalidatePath("/", "layout");
}

/** Aviso para aceptar versiones nuevas de los Términos y la Política de privacidad. */
export function LegalUpdateBanner({ pending }: { pending: ("terminos" | "privacidad")[] }) {
  if (!pending.length) return null;
  return (
    <div role="region" aria-label="Actualización de documentos legales" className="border-b border-primary-100 bg-primary-50">
      <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm md:px-8">
        <p className="flex items-start gap-2 text-primary-900">
          <FileText className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span>
            Actualizamos {pending.map((d, i) => (
              <span key={d}>{i > 0 && " y "}<Link href={LEGAL[d].href} target="_blank" className="font-medium underline underline-offset-2">{LEGAL[d].titulo.toLowerCase()}</Link></span>
            ))} para incluir el asistente con IA, el análisis de bases y la analítica de competencia.
          </span>
        </p>
        <form action={acceptCurrent}>
          <button className="btn-primary px-3 py-1.5">He leído y acepto</button>
        </form>
      </div>
    </div>
  );
}
