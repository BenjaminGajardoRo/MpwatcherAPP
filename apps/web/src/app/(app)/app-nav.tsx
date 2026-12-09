"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { BarChart3, Bell, Compass, Crosshair, LayoutDashboard, SlidersHorizontal, UserRound } from "lucide-react";

const ITEMS = [
  { href: "/panel", label: "Panel", icon: LayoutDashboard },
  { href: "/explorar", label: "Explorar licitaciones", icon: Compass },
  { href: "/perfiles", label: "Perfiles de búsqueda", icon: SlidersHorizontal },
  { href: "/analitica", label: "Analítica", icon: BarChart3 },
  { href: "/competencia", label: "Competencia", icon: Crosshair },
  { href: "/novedades", label: "Novedades", icon: Bell, badge: true },
  { href: "/cuenta", label: "Mi cuenta", icon: UserRound },
];

export function AppNav({ unread = 0 }: { unread?: number }) {
  const path = usePathname();
  return (
    <nav aria-label="Aplicación" className="flex gap-1 overflow-x-auto px-3 pb-3 md:flex-col md:pb-0">
      {ITEMS.map(({ href, label, icon: Icon, badge }) => {
        const active = path === href || path.startsWith(href + "/");
        return (
          <Link
            key={href}
            href={href}
            aria-current={active ? "page" : undefined}
            className={`flex shrink-0 items-center gap-3 rounded-md px-3 py-2 text-sm transition-colors ${
              active ? "bg-white/10 font-medium text-white" : "text-primary-100/80 hover:bg-white/5 hover:text-white"
            }`}
          >
            <Icon className="size-4" aria-hidden /> {label}
            {badge && unread > 0 && (
              <span className="tabular ml-auto rounded-full bg-[#e0a526] px-1.5 text-[11px] font-semibold text-primary-950" aria-label={`${unread} sin leer`}>
                {unread > 99 ? "99+" : unread}
              </span>
            )}
          </Link>
        );
      })}
    </nav>
  );
}
