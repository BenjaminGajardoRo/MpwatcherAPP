import Link from "next/link";
import { BellRing, Check, Clock, FileSearch, Filter, Sparkles, TrendingUp } from "lucide-react";
import { Logo } from "@/components/logo";
import { SiteFooter } from "@/components/site-footer";
import { createAdminClient } from "@/lib/supabase/server";
import { formatCLP } from "@/lib/format";

export const revalidate = 600;

async function getStats() {
  try {
    const db = createAdminClient();
    const [{ count: abiertas }, { count: analizadas }, { data: plans }] = await Promise.all([
      db.from("tenders").select("codigo", { count: "exact", head: true }).eq("estado", 5).gt("fecha_cierre", new Date().toISOString()),
      db.from("tender_ai").select("tender_codigo", { count: "exact", head: true }),
      db.from("plans").select("code, name, price_clp, features, limits").gt("price_clp", 0).order("sort_order"),
    ]);
    return { abiertas: abiertas ?? 0, analizadas: analizadas ?? 0, plans: plans ?? [] };
  } catch {
    return { abiertas: 0, analizadas: 0, plans: [] };
  }
}

const PLAN_COPY: Record<string, { tagline: string; bullets: string[]; cta: string }> = {
  pro: {
    tagline: "Para pymes que postulan todos los meses.",
    bullets: ["10 perfiles de búsqueda", "Seguimiento ilimitado de licitaciones", "Avisos en tu computador o celular", "Análisis de bases en PDF con IA (40 al mes)", "Asistente con IA: 500 mensajes al mes", "Analítica de rubros e historial de adjudicaciones"],
    cta: "Contratar Base",
  },
  team: {
    tagline: "Para competir con información.",
    bullets: ["Todo lo de Base", "Competidores clave de tu rubro", "Rastreo de competencia: te avisamos cuando ganan", "Ficha de cada competidor: rubros, compradores y cara a cara", "30 perfiles y 2.000 mensajes al asistente", "Conexión con otros asistentes (API/MCP)"],
    cta: "Contratar Pro",
  },
};

export default async function Home() {
  const { abiertas, plans } = await getStats();

  return (
    <div className="bg-surface">
      {/* Franja superior informativa */}
      <div className="bg-primary-950 px-4 py-2 text-center text-xs text-primary-100">
        Servicio privado e independiente. MPWatcher no es un sitio oficial del Estado ni de ChileCompra.
      </div>

      <header className="sticky top-0 z-20 border-b border-border bg-surface/95 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4">
          <Logo />
          <nav className="hidden items-center gap-7 text-sm text-neutral-700 md:flex" aria-label="Principal">
            <a href="#como-funciona" className="hover:text-primary-700">Cómo funciona</a>
            <a href="#planes" className="hover:text-primary-700">Planes</a>
            <a href="#preguntas" className="hover:text-primary-700">Preguntas frecuentes</a>
          </nav>
          <div className="flex items-center gap-2">
            <Link href="/ingresar" className="btn-ghost hidden sm:inline-flex">Ingresar</Link>
            <Link href="/registro" className="btn-primary">Prueba gratis</Link>
          </div>
        </div>
      </header>

      <main>
        {/* Hero */}
        <section className="relative overflow-hidden border-b border-border bg-gradient-to-b from-primary-50 to-surface">
          <div className="mx-auto grid max-w-6xl gap-12 px-4 py-16 md:grid-cols-[1.1fr_1fr] md:py-24">
            <div>
              <p className="badge mb-5 bg-primary-100 text-primary-800">
                <Sparkles className="size-3.5" aria-hidden /> Monitoreo de Mercado Público con IA
              </p>
              <h1 className="font-display text-4xl font-bold leading-tight tracking-tight text-primary-950 md:text-5xl">
                Deja de buscar licitaciones. Te avisamos cuando aparece la tuya.
              </h1>
              <p className="mt-5 max-w-xl text-lg text-neutral-700">
                MPWatcher revisa Mercado Público cada 10 minutos, entiende cada licitación con inteligencia artificial y te
                notifica solo las que calzan con tu rubro, región y presupuesto.
              </p>
              <div className="mt-8 flex flex-wrap gap-3">
                <Link href="/registro" className="btn-primary px-6 py-3 text-base">Prueba 7 días gratis</Link>
                <a href="#como-funciona" className="btn-secondary px-6 py-3 text-base">Ver cómo funciona</a>
              </div>
              <dl className="mt-10 grid max-w-md grid-cols-2 gap-6">
                <div>
                  <dt className="text-sm text-muted">Licitaciones abiertas hoy</dt>
                  <dd className="tabular font-display text-3xl font-bold text-primary-900">
                    {abiertas > 0 ? abiertas.toLocaleString("es-CL") : "+4.000"}
                  </dd>
                </div>
                <div>
                  <dt className="text-sm text-muted">Frecuencia de revisión</dt>
                  <dd className="font-display text-3xl font-bold text-primary-900">10 min</dd>
                </div>
              </dl>
            </div>

            {/* Ejemplo de alerta */}
            <div className="flex items-center" aria-hidden>
              <div className="card w-full p-5 shadow-[0_12px_40px_-12px_rgba(10,42,79,0.25)]">
                <div className="mb-4 flex items-center gap-2 text-sm font-medium text-primary-800">
                  <BellRing className="size-4" /> Nueva oportunidad para «Insumos de oficina»
                </div>
                <p className="text-xs text-muted tabular">2341-118-LE26 · Hospital Regional de Talca</p>
                <h3 className="mt-1 font-semibold text-neutral-900">Adquisición de resmas de papel y artículos de escritorio</h3>
                <p className="mt-2 text-sm text-neutral-700">
                  Compra de 1.200 resmas tamaño carta y útiles para unidades clínicas, con entrega única en bodega central.
                </p>
                <div className="mt-4 flex flex-wrap gap-2">
                  <span className="badge bg-neutral-100 text-neutral-700">LE · 100 a 1.000 UTM</span>
                  <span className="badge bg-neutral-100 text-neutral-700">Maule</span>
                  <span className="badge bg-success-50 text-success">Apta para pyme</span>
                  <span className="badge bg-warning-50 text-warning"><Clock className="size-3" /> Cierra en 6 días</span>
                </div>
                <div className="mt-5">
                  <div className="mb-1 flex justify-between text-xs"><span className="text-muted">Coincidencia con tu perfil</span><span className="font-semibold text-primary-800">92%</span></div>
                  <div className="h-2 rounded-full bg-neutral-100"><div className="h-2 w-[92%] rounded-full bg-primary-600" /></div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Problema */}
        <section className="mx-auto max-w-6xl px-4 py-16">
          <div className="grid gap-6 md:grid-cols-3">
            {[
              { icon: Clock, title: "Horas perdidas cada semana", text: "Revisar el buscador de Mercado Público a mano, todos los días, quita tiempo a tu negocio." },
              { icon: FileSearch, title: "Bases largas y complejas", text: "Leer decenas de páginas para saber si vale la pena postular. La IA te entrega lo esencial." },
              { icon: TrendingUp, title: "Oportunidades que se escapan", text: "Las licitaciones pequeñas cierran rápido. Una alerta a tiempo marca la diferencia." },
            ].map(({ icon: Icon, title, text }) => (
              <div key={title} className="card p-6">
                <Icon className="mb-4 size-6 text-primary-700" aria-hidden />
                <h2 className="font-semibold text-neutral-900">{title}</h2>
                <p className="mt-2 text-sm text-neutral-700">{text}</p>
              </div>
            ))}
          </div>
        </section>

        {/* Cómo funciona */}
        <section id="como-funciona" className="border-y border-border bg-neutral-50">
          <div className="mx-auto max-w-6xl px-4 py-16">
            <h2 className="font-display text-3xl font-bold text-primary-950">Cómo funciona</h2>
            <p className="mt-2 max-w-2xl text-neutral-700">Configúralo una vez en menos de 3 minutos.</p>
            <ol className="mt-10 grid gap-8 md:grid-cols-3">
              {[
                { icon: Filter, title: "Describe tu negocio", text: "Indica qué vendes, tus palabras clave, regiones donde operas y montos de interés." },
                { icon: Sparkles, title: "La IA analiza cada licitación", text: "Resumimos cada proceso nuevo, detectamos su rubro y calculamos qué tan bien calza contigo." },
                { icon: BellRing, title: "Recibe solo lo relevante", text: "Te avisamos por correo o notificación en tu computador o celular, con el plazo de cierre a la vista." },
              ].map(({ icon: Icon, title, text }, i) => (
                <li key={title} className="relative">
                  <span className="tabular mb-4 flex size-10 items-center justify-center rounded-full bg-primary-900 font-semibold text-white">{i + 1}</span>
                  <h3 className="flex items-center gap-2 font-semibold text-neutral-900"><Icon className="size-4 text-primary-700" aria-hidden />{title}</h3>
                  <p className="mt-2 text-sm text-neutral-700">{text}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* Planes */}
        <section id="planes" className="mx-auto max-w-6xl px-4 py-16">
          <h2 className="font-display text-3xl font-bold text-primary-950">Planes</h2>
          <p className="mt-2 text-neutral-700">Prueba 7 días gratis, sin tarjeta. Cambia de plan cuando lo necesites. Precios en pesos chilenos, IVA incluido.</p>
          <div className="mx-auto mt-10 grid max-w-4xl gap-6 md:grid-cols-2">
            {(plans.length ? plans : [{ code: "pro", name: "Base", price_clp: 24990 }, { code: "team", name: "Pro", price_clp: 45990 }]).map((p) => {
              const copy = PLAN_COPY[p.code];
              const featured = p.code === "team";
              return (
                <div key={p.code} className={`card flex flex-col p-6 ${featured ? "border-2 border-primary-700 shadow-lg" : ""}`}>
                  {featured && <span className="badge mb-3 w-fit bg-primary-700 text-white">Recomendado</span>}
                  <h3 className="font-display text-xl font-bold text-primary-950">{p.name}</h3>
                  <p className="mt-1 text-sm text-muted">{copy?.tagline}</p>
                  <p className="mt-5">
                    <span className="tabular font-display text-4xl font-bold text-neutral-900">{p.price_clp === 0 ? "$0" : formatCLP(p.price_clp)}</span>
                    {p.price_clp > 0 && <span className="text-sm text-muted"> /mes</span>}
                  </p>
                  <ul className="mt-6 flex-1 space-y-2.5 text-sm">
                    {copy?.bullets.map((b) => (
                      <li key={b} className="flex gap-2"><Check className="mt-0.5 size-4 shrink-0 text-success" aria-hidden />{b}</li>
                    ))}
                  </ul>
                  {/* <a> y no <Link>: la ruta guarda el plan elegido y no debe precargarse */}
                  <a href={p.price_clp > 0 ? `/contratar/${p.code}` : "/registro"} className={`mt-8 ${featured ? "btn-primary" : "btn-secondary"}`}>{copy?.cta}</a>
                </div>
              );
            })}
          </div>
        </section>

        {/* FAQ */}
        <section id="preguntas" className="border-t border-border bg-neutral-50">
          <div className="mx-auto max-w-3xl px-4 py-16">
            <h2 className="font-display text-3xl font-bold text-primary-950">Preguntas frecuentes</h2>
            <div className="mt-8 divide-y divide-border">
              {[
                ["¿MPWatcher es un servicio oficial?", "No. Es un servicio privado e independiente que utiliza la información pública disponible en la API de Mercado Público. La postulación siempre se realiza directamente en mercadopublico.cl."],
                ["¿De dónde salen los datos?", "De la API pública de Mercado Público (ChileCompra), consultada cada 10 minutos. Cada alerta incluye el enlace a la ficha oficial de la licitación."],
                ["¿Qué tan confiables son los resúmenes con IA?", "Son una ayuda para decidir rápido, no reemplazan las bases. Siempre revisa los documentos oficiales antes de postular."],
                ["¿Necesito estar inscrito en Mercado Público?", "Para recibir alertas no. Para postular a una licitación sí debes estar registrado como proveedor del Estado."],
                ["¿Puedo cancelar cuando quiera?", "Sí. Los planes son mensuales, sin permanencia, y puedes cancelar la renovación cuando quieras desde tu cuenta."],
              ].map(([q, a]) => (
                <details key={q} className="group py-4">
                  <summary className="cursor-pointer list-none font-medium text-neutral-900 marker:hidden">
                    <span className="flex items-center justify-between gap-4">{q}<span className="text-primary-700 transition group-open:rotate-45">+</span></span>
                  </summary>
                  <p className="mt-3 text-sm text-neutral-700">{a}</p>
                </details>
              ))}
            </div>
          </div>
        </section>

        {/* CTA final */}
        <section className="bg-primary-900">
          <div className="mx-auto flex max-w-6xl flex-col items-start justify-between gap-6 px-4 py-14 md:flex-row md:items-center">
            <div>
              <h2 className="font-display text-2xl font-bold text-white">Tu próxima venta al Estado puede publicarse hoy.</h2>
              <p className="mt-2 text-primary-100">Prueba 7 días gratis y recibe tus primeras oportunidades en minutos.</p>
            </div>
            <Link href="/registro" className="btn bg-white px-6 py-3 text-base text-primary-900 hover:bg-primary-50">Comenzar ahora</Link>
          </div>
        </section>
      </main>

      <SiteFooter />
    </div>
  );
}
