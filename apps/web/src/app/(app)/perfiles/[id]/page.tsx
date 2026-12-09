import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ProfileForm } from "../profile-form";
import { loadProfileFormData } from "../form-data";

export const metadata: Metadata = { title: "Editar perfil" };

export default async function EditProfilePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase, plan, maxKeywords, catalog, orgRut, orgCompany } = await loadProfileFormData();
  const { data: profile } = await supabase
    .from("watch_profiles")
    .select("id, name, description, keywords, excluded_keywords, unspsc, regions, categorias, tipos, monto_min, monto_max, min_score")
    .eq("id", id)
    .maybeSingle();
  if (!profile) notFound();
  return (
    <>
      <h1 className="mb-8 font-display text-2xl font-bold text-primary-950 md:text-3xl">Editar «{profile.name}»</h1>
      <ProfileForm initial={profile} plan={plan} maxKeywords={maxKeywords} catalog={catalog} orgRut={orgRut} orgCompany={orgCompany} />
    </>
  );
}
