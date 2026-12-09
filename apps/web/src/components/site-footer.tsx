import Link from "next/link";
import { ShieldCheck } from "lucide-react";
import { Logo } from "@/components/logo";
import { BUSINESS, filled } from "@/lib/business";
import { LEGAL } from "@/lib/legal";

/** Pie de página público con datos del responsable y enlaces legales. */
export function SiteFooter() {
  return (
    <footer className="bg-primary-950 text-primary-100">
      <div className="mx-auto grid max-w-6xl gap-8 px-4 py-10 md:grid-cols-[1.4fr_1fr_1fr]">
        <div>
          <Logo inverted />
          <p className="mt-3 max-w-md text-sm">Alertas inteligentes de licitaciones públicas para pymes chilenas. {BUSINESS.origen}.</p>
          <p className="mt-3 flex items-start gap-2 text-xs text-primary-100/80">
            <ShieldCheck className="mt-0.5 size-4 shrink-0" aria-hidden />
            MPWatcher no es un servicio oficial del Estado de Chile ni de la Dirección ChileCompra. Los datos provienen de fuentes públicas de Mercado Público.
          </p>
        </div>
        <nav aria-label="Legal">
          <p className="text-sm font-semibold text-white">Legal</p>
          <ul className="mt-3 space-y-2 text-sm">
            {Object.values(LEGAL).map((d) => (
              <li key={d.href}><Link href={d.href} className="hover:text-white hover:underline">{d.titulo}</Link></li>
            ))}
          </ul>
        </nav>
        <div className="text-sm">
          <p className="font-semibold text-white">Responsable</p>
          <address className="mt-3 space-y-1 not-italic text-primary-100/90">
            <p>{BUSINESS.razonSocial}</p>
            {filled(BUSINESS.rut) && <p>RUT {BUSINESS.rut}</p>}
            {filled(BUSINESS.domicilio) && <p>{BUSINESS.domicilio}</p>}
            {filled(BUSINESS.emailContacto) && <p>{BUSINESS.emailContacto}</p>}
          </address>
        </div>
      </div>
      <div className="border-t border-white/10">
        <p className="mx-auto max-w-6xl px-4 py-4 text-xs text-primary-100/70">© {new Date().getFullYear()} {BUSINESS.marca}. Todos los derechos reservados.</p>
      </div>
    </footer>
  );
}
