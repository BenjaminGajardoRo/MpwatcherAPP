import type { Metadata } from "next";
import Link from "next/link";
import { BUSINESS } from "@/lib/business";
import { LegalDocument, ResponsableCard } from "../doc";

export const metadata: Metadata = { title: "Términos y condiciones" };

export default function TermsPage() {
  return (
    <LegalDocument
      doc="terminos"
      intro={
        <>
          <strong>En resumen:</strong> {BUSINESS.marca} te ayuda a encontrar licitaciones públicas, pero no es un servicio
          oficial del Estado. La información proviene de fuentes públicas y los resúmenes con IA pueden contener errores:
          revisa siempre las bases oficiales antes de postular. Puedes cancelar tu plan cuando quieras.
        </>
      }
    >
      <h2>1. Aceptación</h2>
      <p>
        Estos términos regulan el uso de {BUSINESS.marca} ({BUSINESS.sitio}). Al crear una cuenta declaras haberlos leído y
        aceptado, junto con la <Link href="/legal/privacidad">Política de privacidad</Link> y la{" "}
        <Link href="/legal/reembolsos">Política de cancelación y reembolsos</Link>. Si actúas en nombre de una empresa,
        declaras tener facultades para obligarla.
      </p>

      <h2>2. Quién presta el servicio</h2>
      <ResponsableCard />

      <h2>3. Qué es {BUSINESS.marca}</h2>
      <p>
        Es un servicio en línea que monitorea las licitaciones publicadas en Mercado Público, las analiza con inteligencia
        artificial y te muestra o notifica las que coinciden con los perfiles de búsqueda que configuras.
      </p>
      <ul>
        <li>
          <strong>No es un servicio oficial.</strong> {BUSINESS.marca} es independiente y no tiene relación con el Estado de
          Chile ni con la Dirección ChileCompra. Las postulaciones se realizan siempre en mercadopublico.cl.
        </li>
        <li>
          <strong>No garantizamos resultados.</strong> No aseguramos que encontrarás todas las licitaciones de tu interés ni
          que te adjudicarás alguna.
        </li>
      </ul>

      <h2>4. Asistente y agentes con IA</h2>
      <p>
        {BUSINESS.marca} incluye un asistente conversacional y procesos automáticos que analizan licitaciones, resumen bases y
        te avisan de cambios. El asistente solo realiza acciones internas y reversibles cuando se lo pides (por ejemplo, seguir
        una licitación o recordar una preferencia) y <strong>nunca actúa en tu nombre ante terceros</strong>: no envía consultas,
        mensajes ni ofertas. Las respuestas y análisis son orientativos y no constituyen asesoría legal ni comercial.
      </p>

      <h2>4.1 Exactitud de la información</h2>
      <p>
        La información de licitaciones y proveedores proviene de la API y de los datos abiertos de Mercado Público, y puede
        tener demoras, errores u omisiones de origen. Los resúmenes, rubros, requisitos y puntajes generados con inteligencia
        artificial son una ayuda orientativa y <strong>pueden ser incorrectos o incompletos</strong>. Antes de tomar
        cualquier decisión, revisa la ficha y las bases oficiales de la licitación. Los plazos y requisitos que rigen son
        siempre los publicados en Mercado Público.
      </p>

      <h2>5. Tu cuenta</h2>
      <ul>
        <li>Debes entregar información veraz y mantenerla actualizada.</li>
        <li>Eres responsable de la confidencialidad de tu contraseña y de la actividad realizada con tu cuenta.</li>
        <li>Debes avisarnos de inmediato a {BUSINESS.emailContacto} si detectas un uso no autorizado.</li>
        <li>El servicio está destinado a personas mayores de 18 años y a empresas.</li>
      </ul>

      <h2>6. Planes, precios y pagos</h2>
      <ul>
        <li>
          Ofrecemos planes pagados de suscripción mensual, con una prueba gratis de 7 días al crear la cuenta que no requiere medio de pago ni se renueva sola. Las características y límites de cada plan se
          publican en la página de <Link href="/#planes">Planes</Link>.
        </li>
        <li>Los precios están en pesos chilenos e incluyen IVA. Emitimos boleta o factura electrónica según corresponda.</li>
        <li>
          Los planes pagados se cobran por adelantado y se renuevan automáticamente cada mes hasta que los canceles. Puedes
          cancelar en cualquier momento, por el mismo medio en que contrataste, sin multas.
        </li>
        <li>
          Si cambiamos un precio, te avisaremos con al menos 30 días de anticipación; el nuevo precio se aplicará desde la
          siguiente renovación y podrás cancelar antes si no estás de acuerdo.
        </li>
        <li>
          Las condiciones de retracto, cancelación y reembolso están en la{" "}
          <Link href="/legal/reembolsos">Política de cancelación y reembolsos</Link>.
        </li>
      </ul>

      <h2>7. Uso aceptable</h2>
      <p>No está permitido:</p>
      <ul>
        <li>Extraer información del servicio de forma masiva o automatizada (scraping, bots), salvo mediante la API que ofrezcamos para ello.</li>
        <li>Revender, sublicenciar o redistribuir el servicio o sus contenidos a terceros.</li>
        <li>Compartir una cuenta entre personas fuera de lo que permita tu plan.</li>
        <li>Usar la información de proveedores para fines distintos a configurar tu propia cuenta, como enviar publicidad no solicitada o elaborar perfiles de personas.</li>
        <li>Intentar vulnerar la seguridad, acceder a datos de otros usuarios o afectar el funcionamiento del servicio.</li>
        <li>Usar el servicio para fines ilícitos o contrarios a la normativa de compras públicas, incluidos los contactos
          prohibidos con funcionarios durante un proceso de compra o cualquier intento de influir indebidamente en una adjudicación.</li>
        <li>Subir documentos que no tengas derecho a usar o que contengan datos personales sensibles de terceros.</li>
        <li>Compartir tus claves API o usarlas para superar los límites de tu plan.</li>
      </ul>

      <h2>8. Disponibilidad</h2>
      <p>
        Procuramos que el servicio esté disponible de forma continua, pero puede haber interrupciones por mantenimiento,
        fallas de proveedores o indisponibilidad de las fuentes de Mercado Público. Avisaremos con anticipación las
        mantenciones programadas cuando sea posible.
      </p>

      <h2>9. Propiedad intelectual</h2>
      <p>
        El software, diseño, marca y contenidos propios de {BUSINESS.marca} nos pertenecen o los usamos con autorización.
        La información pública de licitaciones pertenece a sus titulares. Tú conservas la titularidad de los datos que
        ingresas, y nos autorizas a usarlos solo para prestarte el servicio.
      </p>

      <h2>10. Datos personales</h2>
      <p>
        Tratamos tus datos según la <Link href="/legal/privacidad">Política de privacidad</Link>.
      </p>

      <h2>11. Responsabilidad</h2>
      <p>
        No somos responsables de las decisiones que tomes en base a la información del servicio, de errores u omisiones en
        las fuentes públicas o en los análisis automatizados, ni de oportunidades no detectadas o notificadas. En la medida
        que la ley lo permita, nuestra responsabilidad total frente a ti se limita al monto que nos hayas pagado en los 12
        meses anteriores al hecho que la origine. Esta limitación no aplica en casos de dolo o culpa grave, y no afecta los
        derechos irrenunciables que te reconoce la Ley N° 19.496 sobre Protección de los Derechos de los Consumidores,
        aplicable también a micro y pequeñas empresas según la Ley N° 20.416.
      </p>

      <h2>12. Suspensión y término</h2>
      <p>
        Puedes eliminar tu cuenta cuando quieras desde <Link href="/cuenta">Mi cuenta</Link>. Podemos suspender o cerrar una
        cuenta que infrinja gravemente estos términos, informándote el motivo. Si cerramos el servicio, te avisaremos con al
        menos 30 días de anticipación y reembolsaremos la parte no utilizada de los períodos pagados.
      </p>

      <h2>13. Cambios a estos términos</h2>
      <p>
        Podemos actualizar estos términos. Publicaremos la nueva versión con su fecha y, si los cambios son relevantes, te
        avisaremos con al menos 15 días de anticipación y te pediremos aceptarlos. Si no estás de acuerdo, puedes cancelar tu
        cuenta antes de su entrada en vigencia.
      </p>

      <h2>14. Ley aplicable y reclamos</h2>
      <p>
        Estos términos se rigen por las leyes de la República de Chile. Cualquier controversia se someterá a los tribunales
        ordinarios de justicia de la ciudad de {BUSINESS.ciudadTribunales}, sin perjuicio del derecho de los consumidores y de
        las micro y pequeñas empresas a recurrir al juzgado de policía local de su domicilio y al Servicio Nacional del
        Consumidor (SERNAC). Antes de cualquier acción, te invitamos a escribirnos a {BUSINESS.emailContacto} para buscar
        una solución.
      </p>
    </LegalDocument>
  );
}
