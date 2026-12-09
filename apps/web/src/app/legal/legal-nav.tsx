"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

export function LegalNav({ items }: { items: { titulo: string; href: string }[] }) {
  const path = usePathname();
  return (
    <nav aria-label="Documentos legales">
      <ul className="flex flex-wrap gap-1 md:flex-col">
        {items.map((i) => (
          <li key={i.href}>
            <Link
              href={i.href}
              aria-current={path === i.href ? "page" : undefined}
              className={`block rounded-md px-3 py-2 text-sm ${path === i.href ? "bg-primary-50 font-medium text-primary-800" : "text-neutral-700 hover:bg-neutral-50"}`}
            >
              {i.titulo}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
