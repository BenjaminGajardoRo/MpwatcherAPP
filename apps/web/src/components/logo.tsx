import Link from "next/link";

export function Logo({ href = "/", inverted = false }: { href?: string; inverted?: boolean }) {
  return (
    <Link href={href} className="inline-flex items-center gap-2.5" aria-label="MPWatcher, inicio">
      <svg width="30" height="30" viewBox="0 0 32 32" aria-hidden="true">
        <rect width="32" height="32" rx="7" fill={inverted ? "#ffffff" : "#0a2a4f"} />
        <path d="M7 21V11l5 6 4-6 4 6 5-6v10" fill="none" stroke={inverted ? "#0a2a4f" : "#ffffff"} strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
        <circle cx="25" cy="8" r="3" fill="#e0a526" />
      </svg>
      <span className={`font-display text-lg font-bold tracking-tight ${inverted ? "text-white" : "text-primary-900"}`}>
        MPWatcher
      </span>
    </Link>
  );
}
