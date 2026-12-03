"use server";

import { z } from "zod";
import { getSession } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

/** Enregistre les informations DC1/DC2 de l'entreprise (réutilisées à chaque candidature). La signature n'est jamais envoyée ici. */
const text = (max: number) => z.string().trim().max(max).optional();
const DcInfo = z.object({
  street: text(200),
  postal_code: text(10),
  city: text(120),
  siret: z.union([z.literal(""), z.string().trim().transform((s) => s.replace(/\s+/g, "")).pipe(z.string().regex(/^\d{14}$/, "Le SIRET compte 14 chiffres."))]).optional(),
  legal_form: text(60),
  email: z.union([z.literal(""), z.email("E-mail invalide.")]).optional(),
  phone: text(40),
  employees: text(40),
  revenue_1: text(40),
  revenue_2: text(40),
  revenue_3: text(40),
  certifications: text(1000),
  references_text: text(4000),
  signatory_name: text(120),
  signatory_role: text(120),
  head_office: text(300),
  is_sme: z.enum(["", "oui", "non"]).optional(),
  registry: text(200),
  fiscal_year_end: z.union([z.literal(""), z.string().trim().regex(/^\d{2}\/\d{2}$/, "Date de clôture au format JJ/MM (ex. 31/12).")]).optional(),
  last_fiscal_year: z.union([z.literal(""), z.string().trim().regex(/^20\d{2}$/, "Dernier exercice : une année (ex. 2025).")]).optional(),
  insurance: text(400),
  decennale: z.enum(["", "oui", "non"]).optional(),
  proof_url: text(300),
  is_legal_rep: z.enum(["", "oui", "non"]).optional(),
  legal_rep_name: text(120),
  legal_rep_role: text(120),
});
export type DcInfoInput = z.input<typeof DcInfo>;

export async function saveDcInfo(input: DcInfoInput): Promise<{ ok: true } | { ok: false; error: string }> {
  const session = await getSession();
  if (!session?.activeCompany) return { ok: false, error: "Connectez-vous avec votre entreprise." };
  const p = DcInfo.safeParse(input);
  if (!p.success) return { ok: false, error: p.error.issues[0]?.message ?? "Informations invalides." };
  const n = (s?: string) => (s && s.trim() ? s.trim() : null);
  const d = p.data;
  const db = await createClient();
  const row = {
    street: n(d.street), postal_code: n(d.postal_code), city: n(d.city), siret: n(d.siret), legal_form: n(d.legal_form),
    email: n(d.email)?.toLowerCase() ?? null, phone: n(d.phone), employees: n(d.employees),
    revenue_1: n(d.revenue_1), revenue_2: n(d.revenue_2), revenue_3: n(d.revenue_3),
    certifications: n(d.certifications), references_text: n(d.references_text),
    signatory_name: n(d.signatory_name), signatory_role: n(d.signatory_role),
    head_office: n(d.head_office), is_sme: n(d.is_sme), registry: n(d.registry), fiscal_year_end: n(d.fiscal_year_end),
    last_fiscal_year: n(d.last_fiscal_year), insurance: n(d.insurance), decennale: n(d.decennale), proof_url: n(d.proof_url),
    is_legal_rep: n(d.is_legal_rep), legal_rep_name: n(d.legal_rep_name), legal_rep_role: n(d.legal_rep_role),
  };
  // Seules les informations envoyées sont mises à jour : enregistrer le DC1 n'efface pas le représentant légal saisi ailleurs
  const sent = Object.fromEntries(Object.entries(row).filter(([k]) => k in input));
  const { error } = await db.from("company_dc_info").upsert({ company_id: session.activeCompany.company.id, ...sent, updated_by: session.userId, updated_at: new Date().toISOString() });
  return error ? { ok: false, error: "Enregistrement impossible. Réessayez." } : { ok: true };
}

/** Enregistre la liste des principales prestations (réutilisée d'une candidature à l'autre). */
export async function saveReferencesList(lines: unknown): Promise<{ ok: true } | { ok: false; error: string }> {
  const session = await getSession();
  if (!session?.activeCompany) return { ok: false, error: "Connectez-vous avec votre entreprise." };
  const Line = z.object({ year: z.string().max(20), client: z.string().max(200), kind: z.enum(["", "public", "privé"]), service: z.string().max(400), amount: z.string().max(40) });
  const p = z.array(Line).max(30).safeParse(lines);
  if (!p.success) return { ok: false, error: "Liste invalide." };
  const db = await createClient();
  const { error } = await db.from("company_dc_info").upsert({ company_id: session.activeCompany.company.id, references_list: p.data, updated_by: session.userId, updated_at: new Date().toISOString() });
  return error ? { ok: false, error: "Enregistrement impossible. Réessayez." } : { ok: true };
}

/** Enregistre le représentant légal (délégation de pouvoir), sans toucher aux autres informations. */
export async function saveLegalRep(name: string, role: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const session = await getSession();
  if (!session?.activeCompany) return { ok: false, error: "Connectez-vous avec votre entreprise." };
  if (typeof name !== "string" || typeof role !== "string" || name.length > 120 || role.length > 120) return { ok: false, error: "Informations invalides." };
  const db = await createClient();
  const { error } = await db.from("company_dc_info").upsert({ company_id: session.activeCompany.company.id, legal_rep_name: name.trim() || null, legal_rep_role: role.trim() || null, updated_by: session.userId, updated_at: new Date().toISOString() });
  return error ? { ok: false, error: "Enregistrement impossible. Réessayez." } : { ok: true };
}
