import type { Metadata } from "next";
import Link from "next/link";
import { BUSINESS } from "@/lib/business";
import { LegalDocument } from "../doc";

export const metadata: Metadata = { title: "Política de cookies" };

export default function CookiesPage() {
  const ref = (process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").match(/https:\/\/([a-z0-9]+)\./)?.[1] ?? "<proyecto>";
  return (
    <LegalDocument
      doc="cookies"
      intro={
        <>
          <strong>En resumen:</strong> solo usamos cookies necesarias para mantener tu sesión iniciada. No usamos cookies
          de publicidad ni de analítica, por eso no te mostramos un aviso para aceptarlas.
        </>
      }
    >
      <h2>1. Qué son las cookies</h2>
      <p>
        Las cookies son pequeños archivos que un sitio web guarda en tu navegador para recordar información entre una
        visita y otra, como que ya iniciaste sesión.
      </p>

      <h2>2. Cookies que usamos</h2>
      <div className="table-wrap">
        <table>
          <thead><tr><th>Nombre</th><th>Tipo</th><th>Finalidad</th><th>Duración</th></tr></thead>
          <tbody>
            <tr>
              <td><code>sb-{ref}-auth-token</code> (puede dividirse en partes <code>.0</code>, <code>.1</code>)</td>
              <td>Propia · estrictamente necesaria</td>
              <td>Mantener tu sesión iniciada de forma segura. Sin ella no puedes ingresar a tu cuenta.</td>
              <td>Hasta que cierres sesión (la sesión se renueva automáticamente mientras la uses)</td>
            </tr>
            <tr>
              <td><code>mpw_plan</code></td>
              <td>Propia · estrictamente necesaria</td>
              <td>Recordar el plan que elegiste mientras creas tu cuenta.</td>
              <td>24 horas</td>
            </tr>
            <tr>
              <td><code>mpw_recovery</code></td>
              <td>Propia · estrictamente necesaria</td>
              <td>Permitir cambiar tu contraseña después de abrir el enlace del correo.</td>
              <td>15 minutos</td>
            </tr>
            <tr>
              <td><code>mpw_pending_email</code></td>
              <td>Propia · estrictamente necesaria</td>
              <td>Mostrar y reenviar el correo de confirmación de tu cuenta.</td>
              <td>24 horas</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p>
        La cookie de sesión se crea cuando ingresas a tu cuenta. Las demás son temporales y solo aparecen si creas una cuenta,
        eliges un plan o recuperas tu contraseña. Si solo visitas el sitio, no guardamos cookies en tu navegador.
      </p>

      <h2>3. Lo que no usamos</h2>
      <ul>
        <li>Cookies de publicidad, remarketing o redes sociales.</li>
        <li>Herramientas de analítica de terceros (como Google Analytics) ni píxeles de seguimiento.</li>
        <li>Fuentes tipográficas o scripts cargados desde servidores de terceros: todo se sirve desde nuestro propio sitio.</li>
      </ul>

      <h2>4. Analítica sin cookies</h2>
      <p>
        Para mejorar el servicio medimos de forma agregada qué páginas y funciones se usan. Esta medición <strong>no usa
        cookies ni almacenamiento en tu navegador</strong>, no registra tu dirección IP y respeta la señal «Global Privacy
        Control» y «Do Not Track» de tu navegador. Si tienes una cuenta, puedes desactivarla en{" "}
        <Link href="/cuenta">Mi cuenta</Link>. Más detalles en la <Link href="/legal/privacidad">Política de privacidad</Link>.
      </p>

      <h2>5. ¿Por qué no pedimos consentimiento?</h2>
      <p>
        Las cookies estrictamente necesarias para prestar un servicio que solicitaste no requieren consentimiento previo. Si
        en el futuro incorporamos cookies que no sean necesarias, te pediremos tu consentimiento antes de activarlas y podrás
        cambiar tu decisión en cualquier momento.
      </p>

      <h2>6. Notificaciones del navegador</h2>
      <p>
        Si activas los avisos en tu navegador, este nos entrega un identificador de suscripción para enviarte
        notificaciones. No es una cookie: lo puedes revocar desde la configuración de notificaciones de tu navegador o desde{" "}
        <Link href="/cuenta">Mi cuenta</Link>.
      </p>

      <h2>7. Cómo administrar las cookies</h2>
      <p>
        Puedes eliminar o bloquear cookies desde la configuración de tu navegador. Si bloqueas la cookie de sesión no podrás
        iniciar sesión en {BUSINESS.marca}.
      </p>

      <h2>8. Contacto</h2>
      <p>Si tienes dudas sobre esta política, escríbenos a {BUSINESS.emailPrivacidad}.</p>
    </LegalDocument>
  );
}
