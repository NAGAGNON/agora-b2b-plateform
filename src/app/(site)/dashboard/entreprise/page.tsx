import Link from "next/link";
import { Building2 as PageIcon } from "lucide-react";
import { DashboardPageHeader } from "@/components/dashboard/page-header";
import { BadgeCheck } from "lucide-react";
import { requireCompany } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { getDepartments, getPlaces, getSectors } from "@/lib/queries/platform";
import { Card, CardHeader } from "@/components/ui/card";
import { Notice } from "@/components/ui/notice";
import { CompanyForm } from "@/components/companies/company-form";
import { FocusHash } from "@/components/companies/focus-hash";
import { LogoForm } from "@/components/dashboard/logo-form";
import { CompanyPhotosForm } from "@/components/dashboard/photo-forms";
import { companyPhotoUrl } from "@/lib/storage-urls";
import { InviteMemberForm, MemberControls } from "@/components/dashboard/profile-forms";
import { COMPANY_ROLE_LABELS } from "@/lib/constants";
import { formatDate } from "@/lib/format";
import { CandidatureInfoForm } from "@/components/companies/candidature-info-form";

export const metadata = { title: "Entreprise" };

export default async function CompanySettingsPage() {
  const session = await requireCompany("/dashboard/entreprise");
  const cid = session.activeCompany.company.id;
  const isAdmin = session.activeCompany.role === "COMPANY_ADMIN";
  const supabase = await createClient();
  const [{ data: company }, { data: members }, { data: invitations }, places, departments, { data: photos }] = await Promise.all([
    supabase.from("companies").select("*, profile:company_profiles(*)").eq("id", cid).single(),
    supabase.from("company_members").select("id, role, created_at, user_id, user:users(full_name, email, job_title)").eq("company_id", cid).order("created_at"),
    isAdmin ? supabase.from("company_invitations").select("*").eq("company_id", cid).is("accepted_at", null) : { data: [] },
    getPlaces(),
    getDepartments(),
    supabase.from("company_photos").select("id, storage_path, caption").eq("company_id", cid).order("position").order("created_at"),
  ]);
  const { data: dc } = await supabase.from("company_dc_info").select("*").eq("company_id", cid).maybeSingle();
  if (!company) return null;
  const profile = Array.isArray(company.profile) ? company.profile[0] : company.profile;
  return (
    <div className="space-y-6">
      <DashboardPageHeader
        icon={<PageIcon />}
        image="/images/illustrations/gratte-ciel.webp"
        title={
          <span className="flex items-center gap-2">
            {company.name}
            {company.verified_at && <BadgeCheck className="size-6 text-teal-600" aria-label="Entreprise vérifiée" />}
          </span>
        }
        description={<>Offre : gratuite · {company.verified_at ? `vérifiée le ${formatDate(company.verified_at)}` : "non vérifiée"}</>}
        action={
          <Link href={`/entreprises/${company.slug}`} className="inline-flex h-10 items-center rounded-xl bg-white px-4 text-sm font-semibold text-teal-700 shadow-sm ring-1 ring-slate-200 hover:ring-teal/40">
            Voir la page publique
          </Link>
        }
      />
      {!company.verified_at && (
        <Notice tone="info" title="Vérification de l'entreprise">
          Renseignez votre SIREN (9 chiffres) ci-dessous : il est contrôlé automatiquement dans l&apos;annuaire officiel des entreprises, et le badge
          « Entreprise vérifiée » s&apos;affiche si le nom correspond.
        </Notice>
      )}
      {isAdmin && (
        <Card id="logo">
          <CardHeader title="Logo de l'entreprise" description={company.logo_path ? "Votre logo est en ligne." : "Ajoutez votre logo pour être reconnu au premier coup d'œil."} />
          <div className="p-5">
            <LogoForm name={company.name} path={company.logo_path} auto={company.logo_source === "AUTO"} />
          </div>
        </Card>
      )}
      {isAdmin && (
        <Card id="photos">
          <CardHeader
            title="Photos de vos prestations"
            description={photos?.length ? `${photos.length} photo${photos.length > 1 ? "s" : ""} sur votre fiche publique.` : "Ajoutez des photos de vos réalisations pour convaincre les acheteurs."}
          />
          <div className="p-5">
            <CompanyPhotosForm max={8} photos={(photos ?? []).map((p) => ({ id: p.id, caption: p.caption, url: companyPhotoUrl(p.storage_path)! }))} />
          </div>
        </Card>
      )}
      <Card>
        <CardHeader title="Profil de l'entreprise" description={isAdmin ? "Visible dans l'annuaire si l'option est cochée." : "Seuls les administrateurs de l'entreprise peuvent le modifier."} />
        <div className="p-5">
          {isAdmin ? (
            <>
              <FocusHash />
              <CompanyForm mode="edit" values={{ ...company, ...(profile ?? {}) }} places={places} departments={departments} sectors={await getSectors()} />
            </>
          ) : (
            <Notice tone="info">Vous êtes membre de cette entreprise. Demandez à un administrateur de modifier le profil.</Notice>
          )}
        </div>
      </Card>
      {isAdmin && (
        <Card id="candidatures" className="scroll-mt-28">
          <CardHeader title="Informations pour vos candidatures" description="Facultatif : remplies une fois, elles pré-remplissent vos documents à chaque appel d'offres." />
          <details className="group p-5">
            <summary className="cursor-pointer text-sm font-semibold text-teal-700">{dc ? "Voir et modifier mes informations" : "Remplir maintenant"}</summary>
            <div className="mt-4">
              <CandidatureInfoForm
                initial={{
                  street: dc?.street ?? "",
                  postal_code: dc?.postal_code ?? company.postal_code ?? "",
                  city: dc?.city ?? company.city ?? "",
                  head_office: dc?.head_office ?? "",
                  siret: dc?.siret ?? "",
                  legal_form: dc?.legal_form ?? "",
                  is_sme: (dc?.is_sme as "oui" | "non" | null) ?? "",
                  email: dc?.email ?? profile?.contact_email ?? "",
                  phone: dc?.phone ?? profile?.contact_phone ?? "",
                  registry: dc?.registry ?? "",
                  proof_url: dc?.proof_url ?? "",
                  last_fiscal_year: dc?.last_fiscal_year ?? "",
                  fiscal_year_end: dc?.fiscal_year_end ?? "",
                  revenue_1: dc?.revenue_1 ?? "",
                  revenue_2: dc?.revenue_2 ?? "",
                  revenue_3: dc?.revenue_3 ?? "",
                  insurance: dc?.insurance ?? "",
                  decennale: (dc?.decennale as "oui" | "non" | null) ?? "",
                  employees: dc?.employees ?? profile?.employees_range ?? "",
                  certifications: dc?.certifications ?? (profile?.certifications ?? []).join(", "),
                  references_text: dc?.references_text ?? profile?.references_text ?? "",
                  signatory_name: dc?.signatory_name ?? session.profile.full_name ?? "",
                  signatory_role: dc?.signatory_role ?? "",
                  is_legal_rep: (dc?.is_legal_rep as "oui" | "non" | null) ?? "",
                }}
              />
            </div>
          </details>
        </Card>
      )}
      <Card id="equipe" className="scroll-mt-28">
        <CardHeader title="Mon équipe" description="Travaillez à plusieurs : tous les membres voient les candidatures, le journal et l'assistant, et peuvent publier et répondre au nom de l'entreprise. Les administrateurs gèrent le profil et l'équipe." />
        <ul className="divide-y divide-slate-100">
          {(members ?? []).map((m) => {
            const u = Array.isArray(m.user) ? m.user[0] : m.user;
            return (
              <li key={m.id} className="flex flex-col gap-2 px-5 py-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-center gap-3">
                  <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-teal to-electric text-sm font-bold text-navy" aria-hidden>
                    {initials(u?.full_name || u?.email || "?")}
                  </span>
                  <div>
                    <p className="font-semibold text-navy">
                      {u?.full_name || u?.email}
                      {u?.job_title && <span className="ml-2 rounded-full bg-sky px-2 py-0.5 text-xs font-medium text-teal-800">{u.job_title}</span>}
                    </p>
                    <p className="text-xs text-slate-500">
                      {u?.email} · depuis le {formatDate(m.created_at)}
                    </p>
                  </div>
                </div>
                <MemberControls memberId={m.id} role={m.role} isSelf={m.user_id === session.userId} canManage={isAdmin} />
              </li>
            );
          })}
        </ul>
        {isAdmin && (
          <div className="border-t border-slate-100 p-5">
            <h3 className="mb-1 text-sm font-bold">Ajouter un membre de mon équipe</h3>
            <p className="mb-3 text-sm text-slate-600">Votre collègue reçoit une invitation par e-mail et rejoint l&apos;entreprise dès son inscription avec cette adresse.</p>
            <InviteMemberForm />
            {invitations && invitations.length > 0 && (
              <div className="mt-4">
                <p className="text-sm font-semibold text-navy">Invitations en attente d&apos;inscription</p>
                <ul className="mt-1 text-sm text-slate-600">
                  {invitations.map((i) => (
                    <li key={i.id}>
                      {i.email}
                      {i.job_title ? ` · ${i.job_title}` : ""} — {COMPANY_ROLE_LABELS[i.role]}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </Card>
    </div>
  );
}

const initials = (name: string) =>
  name
    .split(/[\s@.]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");
