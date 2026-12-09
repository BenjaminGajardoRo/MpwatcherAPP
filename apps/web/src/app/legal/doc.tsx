import { AlertTriangle } from "lucide-react";
import { BUSINESS, businessPending, filled } from "@/lib/business";
import { formatLegalDate, LEGAL, type LegalDoc } from "@/lib/legal";

/** Envoltorio común de un documento legal: título, versión, fecha y tipografía de lectura. */
export function LegalDocument({ doc, intro, children }: { doc: LegalDoc; intro?: React.ReactNode; children: React.ReactNode }) {
  const meta = LEGAL[doc];
  return (
    <article className="legal max-w-3xl">
      {businessPending && process.env.NODE_ENV !== "production" && (
        <p className="mb-6 flex gap-2 rounded-md border border-warning/30 bg-warning-50 p-3 text-sm text-warning">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
          Faltan los correos de contacto y de privacidad. Complétalos en src/lib/business.ts antes de publicar.
        </p>
      )}
      <h1 className="font-display text-3xl font-bold text-primary-950">{meta.titulo}</h1>
      <p className="mt-2 text-sm text-muted">
        Versión {meta.version} · Vigente desde el {formatLegalDate(meta.fecha)}
      </p>
      {intro && <div className="mt-6 rounded-md bg-primary-50 p-4 text-sm text-primary-900">{intro}</div>}
      <div className="mt-8">{children}</div>
    </article>
  );
}

/** Ficha del responsable, reutilizada en varios documentos. */
export function ResponsableCard() {
  return (
    <dl className="not-prose my-4 grid gap-x-6 gap-y-2 rounded-md border border-border p-4 text-sm sm:grid-cols-[180px_1fr]">
      {(
        [
          ["Empresa", BUSINESS.razonSocial],
          ["RUT", BUSINESS.rut],
          ["Domicilio", BUSINESS.domicilio],
          ["Representante legal", BUSINESS.representante],
          ["Contacto general", BUSINESS.emailContacto],
          ["Privacidad y datos", BUSINESS.emailPrivacidad],
        ] as const
      )
        .filter(([, v]) => filled(v))
        .map(([k, v]) => (
          <div key={k} className="contents"><dt className="text-muted">{k}</dt><dd>{v}</dd></div>
        ))}
    </dl>
  );
}
