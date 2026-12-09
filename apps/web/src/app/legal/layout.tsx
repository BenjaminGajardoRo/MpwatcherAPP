import Link from "next/link";
import { Logo } from "@/components/logo";
import { SiteFooter } from "@/components/site-footer";
import { LEGAL } from "@/lib/legal";
import { LegalNav } from "./legal-nav";

export default function LegalLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col bg-surface">
      <header className="border-b border-border">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4">
          <Logo />
          <Link href="/" className="text-sm text-primary-700 hover:underline">Volver al inicio</Link>
        </div>
      </header>
      <div className="mx-auto grid w-full max-w-6xl flex-1 gap-10 px-4 py-10 md:grid-cols-[220px_1fr] md:py-14">
        <aside>
          <p className="mb-3 text-xs font-medium uppercase tracking-wide text-muted">Documentos legales</p>
          <LegalNav items={Object.values(LEGAL).map(({ titulo, href }) => ({ titulo, href }))} />
        </aside>
        <main className="min-w-0">{children}</main>
      </div>
      <SiteFooter />
    </div>
  );
}
