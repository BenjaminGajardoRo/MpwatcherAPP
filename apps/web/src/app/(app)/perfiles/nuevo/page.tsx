import type { Metadata } from "next";
import { ProfileForm } from "../profile-form";
import { loadProfileFormData } from "../form-data";

export const metadata: Metadata = { title: "Nuevo perfil" };

export default async function NewProfilePage() {
  const { plan, maxKeywords, catalog, orgRut, orgCompany } = await loadProfileFormData();
  return (
    <>
      <h1 className="font-display text-2xl font-bold text-primary-950 md:text-3xl">Nuevo perfil de búsqueda</h1>
      <p className="mb-8 mt-1 text-sm text-muted">Cuéntanos qué vendes y te mostraremos de inmediato las licitaciones abiertas que calzan.</p>
      <ProfileForm plan={plan} maxKeywords={maxKeywords} catalog={catalog} orgRut={orgRut} orgCompany={orgCompany} />
    </>
  );
}
