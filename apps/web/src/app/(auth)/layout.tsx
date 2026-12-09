import Link from "next/link";
import { Logo } from "@/components/logo";
import { LEGAL } from "@/lib/legal";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col bg-gradient-to-b from-primary-50 to-background">
      <header className="mx-auto w-full max-w-6xl px-4 py-5"><Logo /></header>
      <main className="flex flex-1 items-start justify-center px-4 pb-16 pt-6 md:pt-12">
        <div className="w-full max-w-md">{children}</div>
      </main>
      <footer className="px-4 pb-6 text-center text-xs text-muted">
        <nav aria-label="Legal" className="mb-2 flex flex-wrap justify-center gap-x-4 gap-y-1">
          {Object.values(LEGAL).map((d) => (
            <Link key={d.href} href={d.href} className="hover:text-primary-700 hover:underline">{d.titulo}</Link>
          ))}
        </nav>
        MPWatcher no es un servicio oficial del Estado ni de ChileCompra.
      </footer>
    </div>
  );
}
