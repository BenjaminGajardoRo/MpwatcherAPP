const Bar = ({ className = "" }: { className?: string }) => <div className={`animate-pulse rounded bg-neutral-200/70 ${className}`} />;

export function CardSkeleton() {
  return (
    <div className="card p-5">
      <Bar className="h-3 w-32" />
      <Bar className="mt-3 h-5 w-3/4" />
      <Bar className="mt-3 h-3 w-full" />
      <Bar className="mt-2 h-3 w-5/6" />
      <div className="mt-4 flex gap-2">
        <Bar className="h-5 w-12" />
        <Bar className="h-5 w-24" />
        <Bar className="h-5 w-28" />
      </div>
    </div>
  );
}

/** Esqueleto genérico del área privada: aparece al instante al navegar. */
export function PageSkeleton({ stats = false, cards = 4, form = false }: { stats?: boolean; cards?: number; form?: boolean }) {
  return (
    <div aria-busy="true" aria-live="polite">
      <span className="sr-only">Cargando…</span>
      <Bar className="h-8 w-64" />
      <Bar className="mt-3 h-4 w-96 max-w-full" />
      {stats && (
        <div className="mt-8 grid grid-cols-2 gap-3 md:grid-cols-4">
          {Array.from({ length: 4 }, (_, i) => (
            <div key={i} className="card p-4"><Bar className="h-3 w-24" /><Bar className="mt-2 h-7 w-12" /></div>
          ))}
        </div>
      )}
      {form ? (
        <div className="mt-8 space-y-6">
          {Array.from({ length: 3 }, (_, i) => (
            <div key={i} className="card space-y-4 p-6"><Bar className="h-5 w-40" /><Bar className="h-10 w-full" /><Bar className="h-24 w-full" /></div>
          ))}
        </div>
      ) : (
        <div className="mt-8 space-y-4">{Array.from({ length: cards }, (_, i) => <CardSkeleton key={i} />)}</div>
      )}
    </div>
  );
}
