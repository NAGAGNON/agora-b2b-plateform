import { NextResponse } from "next/server";
import { z } from "zod";
import { getSession } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { storedBrief } from "@/lib/tender-brief";
import type { DcCompany, DcTender } from "@/lib/dc-forms";

/** DC1 ou DC2 pré-rempli (?form=dc1|dc2), au format Word ; ?format=json renvoie les données pour le formulaire du site. Gratuit pour toute entreprise connectée. */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  if (!z.uuid().safeParse(id).success) return new NextResponse("Introuvable", { status: 404 });
  const form = new URL(req.url).searchParams.get("form") === "dc2" ? "dc2" : "dc1";
  const session = await getSession();
  if (!session) return NextResponse.redirect(new URL(`/connexion?suite=${encodeURIComponent(`/dashboard/candidatures/${id}`)}`, req.url));
  if (!session.activeCompany) return NextResponse.redirect(new URL("/onboarding/entreprise", req.url));
  const cid = session.activeCompany.company.id;
  const db = await createClient();
  const [{ data: o }, { data: co }, { data: p }, { data: dc }, brief] = await Promise.all([
    db.from("opportunities").select("title, external_buyer_name, response_deadline").eq("id", id).maybeSingle(),
    db.from("companies").select("name, siren, city, postal_code").eq("id", cid).maybeSingle(),
    db.from("company_profiles").select("contact_email, contact_phone, employees_range, references_text, certifications").eq("company_id", cid).maybeSingle(),
    db.from("company_dc_info").select("*").eq("company_id", cid).maybeSingle(),
    storedBrief(id, createAdminClient()),
  ]);
  if (!o || !co) return new NextResponse("Introuvable", { status: 404 });
  const { data: src } = await createAdminClient().from("tender_briefs").select("source_ref").eq("opportunity_id", id).maybeSingle();
  // Ce que l'entreprise a saisi sur le site (DC1/DC2) passe avant la fiche entreprise.
  const pick = (saved: string | null | undefined, base: string | null | undefined) => (saved && saved.trim() ? saved.trim() : (base ?? null));
  const company: DcCompany = {
    name: co.name,
    siren: co.siren,
    city: pick(dc?.city, co.city),
    postal_code: pick(dc?.postal_code, co.postal_code),
    email: pick(dc?.email, p?.contact_email ?? session.email),
    phone: pick(dc?.phone, p?.contact_phone),
    employees: pick(dc?.employees, p?.employees_range),
    references: pick(dc?.references_text, p?.references_text),
    certifications: dc?.certifications?.trim() ? dc.certifications.split(/\s*[,;]\s*/).filter(Boolean) : (p?.certifications ?? []),
    street: dc?.street ?? null,
    siret: dc?.siret ?? null,
    legal_form: dc?.legal_form ?? null,
    revenue: [dc?.revenue_1 ?? null, dc?.revenue_2 ?? null, dc?.revenue_3 ?? null],
    // Par défaut, la personne inscrite : elle n'a plus qu'à vérifier
    signatory_name: dc?.signatory_name ?? (session.profile.full_name?.trim() || null),
    signatory_role: dc?.signatory_role ?? null,
    head_office: dc?.head_office ?? null,
    is_sme: dc?.is_sme ?? null,
    registry: dc?.registry ?? null,
    fiscal_year_end: dc?.fiscal_year_end ?? null,
    last_fiscal_year: dc?.last_fiscal_year ?? null,
    insurance: dc?.insurance ?? null,
    decennale: dc?.decennale ?? null,
    proof_url: dc?.proof_url ?? null,
    is_legal_rep: dc?.is_legal_rep ?? null,
  };
  const tender: DcTender = { title: o.title, buyer: o.external_buyer_name, reference: src?.source_ref ?? null, lots: brief?.lots ?? [], deadline: o.response_deadline };
  if (new URL(req.url).searchParams.get("format") === "json")
    return NextResponse.json({ company, tender, refs: dc?.references_list ?? null, legal: { is: dc?.is_legal_rep ?? null, name: dc?.legal_rep_name ?? null, role: dc?.legal_rep_role ?? null } }, { headers: { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex" } });
  // Plus de téléchargement direct d'un document incomplet : on remplit et on signe dans la fiche de candidature.
  void form;
  return NextResponse.redirect(new URL(`/dashboard/candidatures/${id}`, req.url));
}
