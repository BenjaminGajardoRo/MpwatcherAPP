# MPWatcher

**Monitoreo inteligente de licitaciones de Mercado Público para pymes chilenas.**

MPWatcher revisa Mercado Público cada 10 minutos, entiende cada licitación y avisa a cada empresa
apenas aparece una oportunidad que calza con lo que vende. Así una pyme deja de revisar el portal a
mano y no se le escapan oportunidades.

Proyecto APT · Duoc UC · 2026 — [mpwatcher.com](https://mpwatcher.com)

---

## El problema

El Estado de Chile publica miles de licitaciones abiertas en Mercado Público. Una pyme no tiene
tiempo de revisarlas todas, los nombres de las licitaciones no siempre usan las mismas palabras que
ella usa y, cuando encuentra una que le sirve, muchas veces ya está por cerrar.

## La solución

| Función | Qué hace |
|---|---|
| **Perfiles de búsqueda** | La empresa describe lo que vende: palabras clave, rubros, regiones y montos. |
| **Coincidencias** | Cada licitación nueva se compara con cada perfil: filtros por región, tipo, monto y rubro, más similitud semántica del texto. |
| **Avisos** | Notificación en el computador o el celular cuando aparece una oportunidad. |
| **Panel y exploración** | Oportunidades ordenadas por coincidencia, cierre o fecha; seguimiento y descarte. |
| **Ficha de la licitación** | Resumen, ítems, fechas, comprador y estado; se actualiza cuando cambia (adjudicada, desierta, etc.). |
| **Análisis de bases** | Lee los documentos PDF de una licitación y extrae requisitos, garantías, plazos y criterios de evaluación. |
| **Asistente** | Chat que responde sobre licitaciones, precios de referencia y adjudicaciones usando los datos del sistema. |
| **Analítica** | Rubros, compradores, montos y tasas de adjudicación a partir del histórico de ChileCompra. |
| **Competencia** | Competidores clave del rubro, ficha de cada competidor y aviso cuando una empresa rastreada gana. |
| **API / MCP** | Conexión de otros sistemas a los datos de la empresa mediante claves de API revocables. |

### Planes

| Plan | Precio mensual (IVA incluido) | Incluye |
|---|---|---|
| **Base** | $24.990 | 10 perfiles, avisos, análisis de bases, asistente (500 mensajes), analítica |
| **Pro** | $45.990 | Todo lo de Base, competencia, 30 perfiles, 2.000 mensajes, API/MCP |

Toda cuenta nueva parte con **7 días de prueba gratis** del plan Base, sin tarjeta. Los pagos son
suscripciones de Mercado Pago.

---

## Arquitectura

```
                  ┌────────────────────────── Supabase ───────────────────────────┐
API Mercado       │  pg_cron ─► Edge Functions ─► Postgres (RLS, pgvector, pgmq)  │
Público  ────────►│  ingest-list · fetch-detail · enrich · track-states           │
Datos abiertos ──►│  dispatch-alerts · agent-worker · mcp                         │
ChileCompra       └──────────────▲────────────────────────────────┬───────────────┘
(GitHub Actions)                 │ Auth + consultas (RLS)         │ Web Push
                                 │                                ▼
                        ┌────────┴─────────┐              Navegador / celular
                        │  Next.js 15      │◄───────────── Usuario
                        │  (apps/web)      │──► Mercado Pago (suscripciones)
                        └──────────────────┘──► Gemini (resúmenes, embeddings, asistente)
```

### Pipeline de datos

```
pg_cron cada 10 min ─► ingest-list     ─► cola tender_detail
pg_cron cada minuto ─► fetch-detail    ─► tenders + tender_items ─► cola tender_enrich
pg_cron cada minuto ─► enrich          ─► resumen + embedding ─► tender_ai
                                          └─► match_tender() ─► matches ─► cola alert_dispatch
pg_cron cada minuto ─► dispatch-alerts ─► avisos push
pg_cron cada 2 h    ─► track-states    ─► cambios de estado (adjudicada, desierta, revocada…)
pg_cron cada hora   ─► notify_competitor_awards() ─► aviso cuando gana un competidor rastreado
GitHub Actions (mensual) ─► datos abiertos de ChileCompra ─► histórico de ofertas y proveedores
```

**Coincidencia** (`compute_match`, en SQL): primero filtros duros (región, tipo, monto, rubro UNSPSC
y exclusiones) y luego

```
puntaje = 0,45 · cobertura de palabras clave + 0,55 · similitud semántica
```

Al crear un perfil, `match_profile` preselecciona candidatas con índices (texto, ítems, rubros y
vecinos HNSW), calcula el puntaje detallado solo de las 400 mejores e inserta en bloque las 300 de
mayor puntaje. Con ~5.000 licitaciones abiertas responde en 1 a 2 segundos.

### Seguridad

- **Row Level Security** en todas las tablas: cada empresa ve solo sus datos.
- Límites de cada plan aplicados en la base de datos, no solo en la interfaz.
- Claves de API guardadas solo como hash SHA-256 y revocables.
- Avisos de Mercado Pago verificados con firma HMAC y protegidos contra repeticiones.
- Secretos fuera del código: `.env` local y Supabase Vault.
- Términos, privacidad, cookies y reembolsos versionados, con re-aceptación al cambiar (Ley 19.628 y Ley 21.719).

---

## Stack

| Capa | Tecnología |
|---|---|
| Frontend y servidor web | Next.js 15 (App Router), React 19, Tailwind CSS v4, TypeScript |
| Base de datos y autenticación | Supabase: Postgres, pgvector, pg_cron, pgmq, Auth, Vault |
| Procesos automáticos | Supabase Edge Functions (Deno) |
| Modelos de lenguaje | Google Gemini (resúmenes, embeddings y asistente) |
| Pagos | Mercado Pago (suscripciones) |
| Avisos | Web Push (VAPID) |
| Datos | API de Mercado Público y datos abiertos de ChileCompra |
| Publicación | Cloudflare Tunnel o cualquier hosting con Node.js 22+ |

## Estructura

```
apps/web/                  Aplicación Next.js
  src/app/(app)/           Panel, explorar, perfiles, oportunidades, analítica, competencia, novedades, cuenta
  src/app/(auth)/          Registro, ingreso, confirmación de correo
  src/app/api/             Chat, análisis de bases, pagos (webhook), calendario (.ics)
  src/lib/                 Supabase, planes, pagos, formato, asistente
supabase/migrations/       Esquema, RLS, planes, pipeline, cron y funciones SQL
supabase/functions/        Edge Functions del pipeline, avisos y servidor MCP
scripts/                   Operación: SQL, invocar funciones, importar datos, publicar
tests/                     Pruebas de planes, competencia, pagos y chat
evals/                     Preguntas de evaluación del asistente
infra/cloudflared/         Configuración del túnel de Cloudflare
.github/workflows/         Importación mensual de datos abiertos
```

---

## Puesta en marcha

Requisitos: **Node.js 22 o superior**, un proyecto de Supabase y las claves listadas en `.env.example`.

```bash
cp .env.example .env              # completar las claves
npm install
npx supabase link --project-ref <ref>
npm run db:push                   # aplica las migraciones
node scripts/setup-secrets.mjs    # carga los secretos en Vault y en las Edge Functions
npm run functions:deploy          # despliega las Edge Functions
npm run dev                       # http://localhost:3000
```

### Producción

```bash
npm run build
npm run start                     # puerto 3000 (o la variable PORT)
npm run public                    # compila, inicia y publica con Cloudflare Tunnel
```

## Pruebas

Se ejecutan contra la base real con cuentas temporales que se borran al terminar; las pruebas SQL
corren dentro de una transacción que se revierte.

| Comando | Qué comprueba |
|---|---|
| `node scripts/smoke-test.mjs` | Flujo principal: RLS, alta con prueba gratis, perfil y coincidencias |
| `node scripts/test-email-confirm.mjs` | Confirmación de correo, incluso desde otro dispositivo |
| `node scripts/test-mcp.mjs` | Servidor MCP: protocolo, herramientas y claves revocadas |
| `node tests/competencia.mjs` | Prueba de 7 días, permisos de cada plan, competencia y avisos |
| `node tests/pagos.mjs` | Pagos de punta a punta contra un Mercado Pago simulado |
| `node tests/chat-seguridad.mjs` | Seguridad y cuotas del asistente |
| `node scripts/psql.mjs -f tests/db/pagos.sql` | Reglas de cobro en la base de datos |
| `node scripts/psql.mjs -f tests/db/regresion_perfiles.sql` | Perfiles, seguimiento y permisos |
| `node scripts/eval-agent.mjs` | Calidad de las respuestas del asistente |

## Scripts útiles

| Comando | Qué hace |
|---|---|
| `node scripts/sql.mjs "<sql>"` | Consulta SQL en el proyecto remoto |
| `node scripts/invoke.mjs <función>` | Ejecuta a mano una Edge Function |
| `node scripts/import-tenders-history.mjs` | Importa el histórico de licitaciones y ofertas |
| `node scripts/import-suppliers.mjs` | Importa el directorio de proveedores |
| `node scripts/crear-cuentas-prueba.mjs` | Crea las cuentas de prueba de cada plan |
| `npm run db:types` | Regenera los tipos de TypeScript de la base |
