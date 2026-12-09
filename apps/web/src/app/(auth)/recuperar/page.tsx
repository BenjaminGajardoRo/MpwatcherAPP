import Link from "next/link";
import type { Metadata } from "next";
import { RequestResetForm } from "../password-forms";

export const metadata: Metadata = { title: "Recuperar contraseña" };

export default function RecoverPage() {
  return (
    <div className="card p-6 shadow-sm md:p-8">
      <h1 className="font-display text-2xl font-bold text-primary-950">Recuperar contraseña</h1>
      <p className="mt-1 text-sm text-muted">Te enviaremos un enlace para crear una nueva.</p>
      <div className="mt-6"><RequestResetForm /></div>
      <p className="mt-6 text-center text-sm">
        <Link href="/ingresar" className="text-primary-700 hover:underline">Volver a ingresar</Link>
      </p>
    </div>
  );
}
