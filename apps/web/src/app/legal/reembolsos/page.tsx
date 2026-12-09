import type { Metadata } from "next";
import Link from "next/link";
import { BUSINESS } from "@/lib/business";
import { LegalDocument } from "../doc";

export const metadata: Metadata = { title: "Cancelación y reembolsos" };

export default function RefundsPage() {
  return (
    <LegalDocument
      doc="reembolsos"
      intro={
        <>
          <strong>En resumen:</strong> puedes cancelar cuando quieras, sin multas. Si contratas un plan pagado por primera vez
          y no te convence, tienes 10 días para pedir la devolución completa.
        </>
      }
    >
      <h2>1. Prueba gratis</h2>
      <p>Al crear tu cuenta tienes 7 días gratis del plan Base, sin medio de pago. Al terminar no se cobra nada: solo dejas de usar el panel y el asistente hasta que contrates. Puedes eliminar tu cuenta en cualquier momento.</p>

      <h2>2. Cómo funcionan los planes pagados</h2>
      <ul>
        <li>Los planes Base y Pro se pagan por adelantado cada mes y se renuevan automáticamente.</li>
        <li>Los pagos los procesa Mercado Pago, que te envía el comprobante. La fecha del próximo cobro está siempre visible en <Link href="/cuenta/plan">Plan y pagos</Link>.</li>
      </ul>

      <h2>3. Cancelación</h2>
      <ul>
        <li>
          Puedes cancelar tu suscripción en cualquier momento desde <Link href="/cuenta/plan">Plan y pagos</Link>, por el mismo medio
          en que la contrataste, sin multas ni trámites adicionales.
        </li>
        <li>
          La cancelación detiene las renovaciones futuras. Mantendrás las funciones del plan pagado hasta el final del período
          ya pagado. Después no podrás usar el panel ni el asistente hasta que vuelvas a contratar, pero tus perfiles y datos se conservan.
        </li>
      </ul>

      <h2>4. Derecho de retracto: 10 días</h2>
      <p>
        Si contratas un plan pagado por primera vez, puedes retractarte dentro de los <strong>10 días corridos</strong>{" "}
        siguientes al primer pago y te devolveremos el <strong>100 % del monto pagado</strong>, sin necesidad de explicar el
        motivo. Este derecho aplica una vez por cliente y no se renueva con cada mes.
      </p>

      <h2>5. Otros casos de reembolso</h2>
      <ul>
        <li><strong>Cobros duplicados o erróneos:</strong> devolución total del monto cobrado en exceso.</li>
        <li><strong>Cobro después de cancelar:</strong> si se te cobró una renovación posterior a tu cancelación, la devolvemos completa.</li>
        <li>
          <strong>Interrupción prolongada del servicio:</strong> si el servicio no está disponible por más de 72 horas
          continuas por causas atribuibles a nosotros, te devolveremos o abonaremos la parte proporcional del período afectado.
        </li>
        <li>
          <strong>Cierre del servicio:</strong> si dejamos de prestar el servicio, devolvemos la parte no utilizada del período pagado.
        </li>
      </ul>
      <p>
        Fuera de estos casos, los meses ya iniciados no se reembolsan de forma proporcional, pero conservarás el acceso hasta
        el final del período pagado.
      </p>

      <h2>6. Cambios de plan</h2>
      <ul>
        <li><strong>Subir de plan:</strong> se aplica de inmediato y solo pagas la diferencia proporcional del período en curso (mínimo $1.000).</li>
        <li><strong>Bajar de plan:</strong> se aplica desde la siguiente renovación.</li>
      </ul>

      <h2>7. Cómo solicitar un reembolso</h2>
      <ol>
        <li>Escríbenos a {BUSINESS.emailContacto} desde el correo de tu cuenta.</li>
        <li>Indica el RUT de la empresa, la fecha del cobro y el motivo (para el retracto basta con indicarlo).</li>
        <li>Responderemos dentro de 5 días hábiles.</li>
      </ol>
      <p>
        Los reembolsos aprobados se devuelven al mismo medio de pago utilizado. El plazo para verlo reflejado depende de tu
        banco o de la pasarela de pago, normalmente entre 5 y 15 días hábiles. Si se emitió boleta o factura, emitiremos la
        nota de crédito correspondiente.
      </p>

      <h2>8. Tus derechos como consumidor</h2>
      <p>
        Esta política no limita los derechos que te otorga la Ley N° 19.496 sobre Protección de los Derechos de los
        Consumidores, aplicable también a micro y pequeñas empresas según la Ley N° 20.416. Si no quedas conforme con
        nuestra respuesta, puedes acudir al Servicio Nacional del Consumidor (SERNAC).
      </p>
    </LegalDocument>
  );
}
