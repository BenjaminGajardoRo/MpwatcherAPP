import type { Metadata } from "next";
import Link from "next/link";
import { BUSINESS, PROVIDERS } from "@/lib/business";
import { LegalDocument, ResponsableCard } from "../doc";

export const metadata: Metadata = { title: "Política de privacidad" };

export default function PrivacyPage() {
  return (
    <LegalDocument
      doc="privacidad"
      intro={
        <>
          <strong>En resumen:</strong> tratamos solo los datos necesarios para mostrarte licitaciones que calzan con tu
          negocio. No vendemos datos, no usamos publicidad ni rastreadores de terceros, y puedes descargar o eliminar tu
          información en cualquier momento desde <Link href="/cuenta">Mi cuenta</Link>.
        </>
      }
    >
      <h2 id="responsable">1. Responsable del tratamiento</h2>
      <p>
        El responsable de los datos personales tratados en {BUSINESS.marca} ({BUSINESS.sitio}) es:
      </p>
      <ResponsableCard />
      <p>
        Esta política se rige por la Ley N° 19.628 sobre Protección de la Vida Privada y por la Ley N° 21.719, que
        regula la protección y el tratamiento de los datos personales y crea la Agencia de Protección de Datos
        Personales, en lo que corresponda según su entrada en vigencia.
      </p>

      <h2 id="datos">2. Qué datos tratamos, para qué y con qué fundamento</h2>
      <div className="table-wrap">
        <table>
          <thead>
            <tr><th>Datos</th><th>Origen</th><th>Finalidad</th><th>Base de licitud</th></tr>
          </thead>
          <tbody>
            <tr>
              <td><strong>Cuenta:</strong> nombre, correo electrónico, contraseña (cifrada con hash, nunca la vemos), nombre de la empresa</td>
              <td>Tú, al registrarte</td>
              <td>Crear y proteger tu cuenta, identificarte e informarte sobre el servicio</td>
              <td>Ejecución del contrato</td>
            </tr>
            <tr>
              <td><strong>Empresa:</strong> RUT, razón social, giro, comuna, región y rubros en que ha vendido al Estado</td>
              <td>Tú y fuentes de acceso público (Mercado Público / datos abiertos ChileCompra)</td>
              <td>Proponerte rubros y palabras clave para configurar tus búsquedas</td>
              <td>Ejecución del contrato</td>
            </tr>
            <tr>
              <td><strong>Perfiles de búsqueda:</strong> descripción del negocio, palabras clave, rubros, regiones, montos y tipos de proceso</td>
              <td>Tú</td>
              <td>Encontrar y ordenar licitaciones relevantes para ti</td>
              <td>Ejecución del contrato</td>
            </tr>
            <tr>
              <td><strong>Uso del servicio:</strong> licitaciones que sigues o descartas y tus valoraciones</td>
              <td>Tú, al usar el panel</td>
              <td>Mostrar tu seguimiento y mejorar la precisión de las coincidencias</td>
              <td>Ejecución del contrato</td>
            </tr>
            <tr>
              <td><strong>Notificaciones:</strong> preferencias y, si activas avisos en el navegador, un identificador de suscripción push</td>
              <td>Tú</td>
              <td>Enviarte avisos de nuevas oportunidades</td>
              <td>Consentimiento (permiso del navegador, revocable)</td>
            </tr>
            <tr>
              <td><strong>Analítica de uso:</strong> páginas visitadas, dominio de origen y acciones dentro del servicio. Sin cookies, sin dirección IP y sin huella del dispositivo</td>
              <td>Tu navegación</td>
              <td>Entender qué funciones se usan y mejorar el producto</td>
              <td>Interés legítimo, con derecho de oposición (puedes desactivarla en <Link href="/cuenta">Mi cuenta</Link>)</td>
            </tr>
            <tr>
              <td><strong>Asistente con IA:</strong> conversaciones con el asistente y tus valoraciones de las respuestas</td>
              <td>Tú, al usar el chat</td>
              <td>Responder tus consultas, mantener el hilo de la conversación y mejorar la calidad de las respuestas</td>
              <td>Ejecución del contrato</td>
            </tr>
            <tr>
              <td><strong>Memoria de la empresa:</strong> preferencias que tú o el asistente guardan (ej. «no nos interesan arriendos»)</td>
              <td>Tú, o el asistente cuando se lo pides</td>
              <td>Personalizar búsquedas y recomendaciones. Puedes verlas y borrarlas en <Link href="/cuenta">Mi cuenta</Link></td>
              <td>Ejecución del contrato</td>
            </tr>
            <tr>
              <td><strong>Bases de licitaciones que subes (PDF):</strong> se analizan y <strong>no se almacenan</strong>; solo guardamos el checklist resultante y el nombre de los archivos</td>
              <td>Tú</td>
              <td>Generar tu checklist de postulación</td>
              <td>Ejecución del contrato</td>
            </tr>
            <tr>
              <td><strong>Novedades y avisos:</strong> cambios en licitaciones que sigues, resúmenes y avisos enviados</td>
              <td>Generados por MPWatcher</td>
              <td>Informarte oportunamente</td>
              <td>Ejecución del contrato</td>
            </tr>
            <tr>
              <td><strong>Claves API</strong> (plan Pro): nombre, fecha de último uso y un resumen cifrado (hash) de la clave; la clave completa nunca se guarda</td>
              <td>Tú</td>
              <td>Permitir que tus asistentes accedan a tus datos de forma segura</td>
              <td>Ejecución del contrato</td>
            </tr>
            <tr>
              <td><strong>Aceptaciones legales:</strong> documento, versión y fecha en que aceptaste</td>
              <td>Tú, al registrarte</td>
              <td>Acreditar la aceptación de los términos vigentes</td>
              <td>Cumplimiento de obligaciones legales e interés legítimo</td>
            </tr>
            <tr>
              <td><strong>Facturación</strong> (solo planes pagados): razón social, RUT, giro, dirección de facturación e historial de pagos</td>
              <td>Tú y Mercado Pago</td>
              <td>Cobrar la suscripción y emitir documentos tributarios</td>
              <td>Ejecución del contrato y obligaciones tributarias</td>
            </tr>
          </tbody>
        </table>
      </div>

      <h3>Lo que no recolectamos</h3>
      <ul>
        <li>Datos sensibles (salud, origen étnico, opiniones políticas, biometría u otros).</li>
        <li>Datos de tarjetas: los pagos los procesa directamente la pasarela de pago; nunca pasan por nuestros servidores.</li>
        <li>Tu ubicación, tus contactos ni tu dirección IP con fines de analítica.</li>
        <li>No usamos cookies publicitarias ni compartimos datos con redes de publicidad, y <strong>no vendemos datos personales</strong>.</li>
      </ul>

      <h2 id="fuentes-publicas">3. Datos obtenidos de fuentes de acceso público</h2>
      <p>
        Para identificar empresas y sugerir rubros mantenemos un directorio construido con los datos abiertos que publica la
        Dirección ChileCompra (órdenes de compra de Mercado Público): razón social, RUT, giro, comuna, región y rubros de
        venta de los proveedores del Estado. Este directorio se usa exclusivamente para ayudar a cada usuario a configurar su
        propia cuenta.
      </p>
      <p>
        Las personas naturales que figuran como proveedores <strong>no aparecen en la búsqueda por nombre</strong>: solo
        pueden encontrarse ingresando su RUT exacto. Si eres titular de esos datos y quieres oponerte a su tratamiento,
        escríbenos a {BUSINESS.emailPrivacidad}.
      </p>
      <p>
        Para el análisis de competencia usamos además el histórico de licitaciones con sus ofertas (oferentes, montos ofertados
        y adjudicados), también publicado como datos abiertos por ChileCompra. Se muestra agregado y las personas naturales
        aparecen <strong>anonimizadas</strong>. Conservamos solo los últimos meses necesarios para el análisis.
      </p>

      <h2 id="ia">4. Uso de inteligencia artificial</h2>
      <p>
        Usamos modelos de IA de Google (Gemini) para resumir licitaciones públicas, sugerir palabras clave, calcular qué tan
        bien calza cada licitación con tus perfiles, responder en el asistente, explicar cambios en licitaciones que sigues y
        analizar las bases que subas. A la IA enviamos únicamente lo necesario para cada tarea: el texto público de las
        licitaciones, tu descripción de negocio, palabras clave, preferencias guardadas, datos de tu empresa, tus preguntas
        en el chat y los PDF que subas para analizar. <strong>Nunca enviamos tu correo, tu contraseña ni datos de pago.</strong>
      </p>
      <p>
        El asistente puede realizar por ti acciones internas y reversibles (seguir una licitación, guardar una preferencia)
        solo cuando se lo pides. <strong>Nunca actúa en tu nombre ante terceros</strong>: no envía mensajes, consultas ni
        ofertas.
      </p>
      {PROVIDERS.geminiPlanPagado ? (
        <p>Contratamos el servicio de Google bajo condiciones pagadas, en las que Google no utiliza el contenido enviado para entrenar ni mejorar sus productos.</p>
      ) : (
        <p>
          Durante la etapa piloto usamos el plan gratuito de la API de Gemini. Según las condiciones de Google para ese plan,
          el contenido enviado puede ser utilizado por Google para mejorar sus productos y revisado por personas. Por eso
          <strong> evita incluir datos personales en la descripción de tu negocio</strong>. Actualizaremos esta política al
          migrar a condiciones pagadas.
        </p>
      )}
      <p>
        El puntaje de coincidencia es un cálculo automatizado que solo ordena información para ti; no produce efectos
        jurídicos ni decide sobre tu participación en licitaciones. Puedes pedir una explicación de cómo se calcula.
      </p>

      <h2 id="encargados">5. Proveedores que tratan datos por cuenta nuestra</h2>
      <p>
        Trabajamos con los siguientes proveedores (encargados de tratamiento), que solo pueden usar los datos para prestarnos
        su servicio. Algunos están fuera de Chile, por lo que existe <strong>transferencia internacional de datos</strong>,
        realizada con proveedores que ofrecen garantías contractuales y medidas de seguridad adecuadas.
      </p>
      <div className="table-wrap">
        <table>
          <thead><tr><th>Proveedor</th><th>Servicio</th><th>Ubicación de los datos</th></tr></thead>
          <tbody>
            <tr><td>Supabase Inc. (sobre Amazon Web Services)</td><td>Base de datos, autenticación y procesos automáticos</td><td>Estados Unidos (Virginia)</td></tr>
            <tr><td>Google LLC — API Gemini</td><td>Inteligencia artificial (ver sección 4)</td><td>Estados Unidos</td></tr>
            <tr><td>{PROVIDERS.hosting}</td><td>Alojamiento del sitio web</td><td>{PROVIDERS.hostingUbicacion}</td></tr>
            <tr><td>Cloudflare, Inc.</td><td>Red de entrega, protección y cifrado HTTPS: el tráfico del sitio pasa por sus servidores</td><td>Red global (incluye Chile y Estados Unidos)</td></tr>
            <tr><td>Servicios push de navegadores (Google, Mozilla, Apple)</td><td>Entrega de notificaciones, solo si las activas; el contenido viaja cifrado</td><td>Según tu navegador</td></tr>
            {PROVIDERS.emailHabilitado && <tr><td>Resend, Inc.</td><td>Envío de correos</td><td>Estados Unidos</td></tr>}
            {PROVIDERS.pagosHabilitados && <tr><td>Mercado Pago</td><td>Procesamiento de pagos: recibe el plan y el monto. Tu correo y los datos de tu tarjeta los ingresas directamente en su sitio</td><td>Según sus condiciones</td></tr>}
          </tbody>
        </table>
      </div>
      <p>
        La Dirección ChileCompra no es un proveedor nuestro: es la fuente pública de la información sobre licitaciones.
        También podemos comunicar datos a autoridades cuando una ley o resolución judicial lo exija.
      </p>

      <h2 id="conservacion">6. Cuánto tiempo conservamos los datos</h2>
      <ul>
        <li><strong>Cuenta, empresa y perfiles:</strong> mientras tu cuenta esté activa. Al eliminarla, se borran de inmediato.</li>
        <li><strong>Analítica de uso:</strong> 13 meses; luego se elimina automáticamente.</li>
        <li><strong>Conversaciones con el asistente:</strong> 12 meses desde la última actividad; luego se eliminan automáticamente.</li>
        <li><strong>PDF de bases que subes:</strong> no se almacenan; se descartan apenas termina el análisis.</li>
        <li><strong>Registros de ejecución de la IA:</strong> 6 meses.</li>
        <li><strong>Registros técnicos y de procesos:</strong> entre 7 y 90 días, según su tipo.</li>
        <li><strong>Aceptaciones legales:</strong> mientras la cuenta exista y hasta 5 años después, para acreditar el cumplimiento.</li>
        <li><strong>Facturación:</strong> 6 años, según la legislación tributaria.</li>
      </ul>

      <h2 id="seguridad">7. Seguridad</h2>
      <p>
        Las comunicaciones viajan cifradas (HTTPS). Las contraseñas se almacenan con hash. Cada organización solo puede
        acceder a sus propios datos mediante políticas de seguridad a nivel de fila en la base de datos, y las claves de
        acceso a los sistemas se guardan separadas del código. Si ocurre una vulneración que afecte tus datos, te
        informaremos y daremos aviso a la autoridad según la ley.
      </p>

      <h2 id="derechos">8. Tus derechos</h2>
      <p>Como titular de datos tienes derecho a:</p>
      <ul>
        <li><strong>Acceso:</strong> saber qué datos tuyos tratamos.</li>
        <li><strong>Rectificación:</strong> corregir datos inexactos o incompletos.</li>
        <li><strong>Supresión:</strong> pedir que eliminemos tus datos.</li>
        <li><strong>Oposición:</strong> oponerte a tratamientos basados en interés legítimo, como la analítica.</li>
        <li><strong>Portabilidad:</strong> recibir tus datos en un formato estructurado y de uso común.</li>
        <li><strong>Bloqueo:</strong> pedir la suspensión temporal de un tratamiento.</li>
      </ul>
      <p>
        Puedes ejercer la mayoría de estos derechos directamente desde <Link href="/cuenta">Mi cuenta</Link> (descargar
        tus datos, desactivar la analítica o eliminar tu cuenta), o escribiendo a {BUSINESS.emailPrivacidad} desde el correo
        asociado a tu cuenta. Responderemos dentro de los plazos legales. Si no quedas conforme, puedes reclamar ante la
        Agencia de Protección de Datos Personales.
      </p>

      <h2 id="cookies">9. Cookies</h2>
      <p>
        Solo usamos cookies estrictamente necesarias para mantener tu sesión iniciada. El detalle está en la{" "}
        <Link href="/legal/cookies">Política de cookies</Link>.
      </p>

      <h2 id="menores">10. Menores de edad</h2>
      <p>{BUSINESS.marca} es un servicio para empresas y personas mayores de 18 años. No tratamos intencionalmente datos de menores.</p>

      <h2 id="cambios">11. Cambios a esta política</h2>
      <p>
        Si modificamos esta política, publicaremos la nueva versión con su fecha. Si el cambio es relevante, te avisaremos
        con al menos 15 días de anticipación y, cuando corresponda, te pediremos aceptarla nuevamente.
      </p>
    </LegalDocument>
  );
}
