"use server";

import { z } from "zod";
import { getSession } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { rateLimit } from "@/lib/rate-limit";
import { logServerError } from "@/lib/errors";
import { BriefSchema } from "@/lib/tender-brief";
import { MEMOIR_PARTS } from "@/lib/memoir-full";
import { askAssistant, buildAssistantContext, suggestMemoir, writeMemoirPart, writeMemoirPartText, type MemoirSuggestion } from "@/lib/application-assistant";

export type AssistantMessage = { id: string; question: string; answer: string; created_at: string; mine: boolean };
type Result = { ok: true; message: AssistantMessage } | { ok: false; error: string };

const Input = z.object({ opportunityId: z.uuid(), question: z.string().trim().min(3, "Votre question est trop courte.").max(1000, "Votre question est trop longue (1 000 caractères au plus).") });
const eur = (n: number) => new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR", maximumFractionDigits: 0 }).format(n);

/** Question à l'assistant d'une candidature : réponse tirée de l'avis, de la fiche synthèse et de la fiche entreprise. */
export async function askApplicationQuestion(opportunityId: string, question: string): Promise<Result> {
  const parsed = Input.safeParse({ opportunityId, question });
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Question invalide." };
  const session = await getSession();
  if (!session?.activeCompany) return { ok: false, error: "Connectez-vous avec votre entreprise." };
  // Garde-fous de coût : par heure et par jour
  if (!(await rateLimit("application-assistant", 20, 3600)) || !(await rateLimit("application-assistant-day", 60, 86_400)))
    return { ok: false, error: "Vous avez posé beaucoup de questions. Réessayez un peu plus tard." };
  const companyId = session.activeCompany.company.id;
  const db = await createClient();
  const [{ data: item }, { data: o }, { data: profile }, { data: co }, { data: history }] = await Promise.all([
    db.from("pipeline_items").select("stage").eq("company_id", companyId).eq("opportunity_id", parsed.data.opportunityId).maybeSingle(),
    db
      .from("opportunities")
      .select("title, origin, external_buyer_name, response_deadline, city, department_code, description, criteria, constraints, budget_min, budget_max, budget_visible")
      .eq("id", parsed.data.opportunityId)
      .maybeSingle(),
    db.from("company_profiles").select("description, references_text, certifications, employees_range, founded_year").eq("company_id", companyId).maybeSingle(),
    db.from("companies").select("name").eq("id", companyId).maybeSingle(),
    db.from("application_questions").select("question, answer").eq("company_id", companyId).eq("opportunity_id", parsed.data.opportunityId).order("created_at", { ascending: false }).limit(4),
  ]);
  if (!o) return { ok: false, error: "Offre introuvable." };
  const admin = createAdminClient();
  const [{ data: sources }, { data: stored }] = await Promise.all([
    admin.from("opportunity_sources").select("original_url").eq("opportunity_id", parsed.data.opportunityId),
    admin.from("tender_briefs").select("content").eq("opportunity_id", parsed.data.opportunityId).maybeSingle(),
  ]);
  const brief = BriefSchema.safeParse(stored?.content);
  const budget =
    o.budget_visible && (o.budget_min || o.budget_max)
      ? o.budget_min && o.budget_max
        ? `${eur(o.budget_min)} à ${eur(o.budget_max)}`
        : eur((o.budget_max ?? o.budget_min) as number)
      : null;
  try {
    const context = await buildAssistantContext({
      opportunity: {
        title: o.title,
        buyer: o.origin === "EXTERNAL" ? o.external_buyer_name : "Entreprise inscrite sur LinkProB2B",
        deadline: o.response_deadline,
        place: [o.city, o.department_code ? `(${o.department_code})` : null].filter(Boolean).join(" ") || null,
        description: o.description,
        criteria: o.criteria,
        constraints: o.constraints,
        budget,
      },
      sources: (sources ?? []).map((s) => s.original_url).filter((u): u is string => Boolean(u)),
      brief: brief.success ? brief.data : null,
      company: {
        name: co?.name ?? session.activeCompany.company.name,
        description: profile?.description ?? null,
        references: profile?.references_text ?? null,
        certifications: profile?.certifications ?? [],
        employees: profile?.employees_range ?? null,
        founded: profile?.founded_year ?? null,
      },
      stage: item?.stage ?? "DETECTED",
    });
    const answer = await askAssistant(context, [...(history ?? [])].reverse(), parsed.data.question);
    if (!answer) return { ok: false, error: "L'assistant n'est pas disponible pour le moment. Réessayez dans quelques minutes." };
    const { data: row, error } = await admin
      .from("application_questions")
      .insert({ company_id: companyId, opportunity_id: parsed.data.opportunityId, user_id: session.userId, question: parsed.data.question, answer })
      .select("id, created_at")
      .single();
    if (error) logServerError("application assistant save", error);
    return { ok: true, message: { id: row?.id ?? crypto.randomUUID(), question: parsed.data.question, answer, created_at: row?.created_at ?? new Date().toISOString(), mine: true } };
  } catch (e) {
    logServerError("application assistant", e);
    return { ok: false, error: "L'assistant n'a pas pu répondre. Réessayez dans quelques minutes." };
  }
}

const PartInput = z.object({
  opportunityId: z.uuid(),
  title: z.string().trim().min(2).max(200),
  current: z.string().max(8000),
  notes: z.string().trim().max(3000, "Vos informations sont trop longues (3 000 caractères au plus)."),
});

/** Rédige une partie du mémoire technique (gratuit, limité pour maîtriser le coût). Rien n'est enregistré ici : le texte revient dans l'éditeur. */
export async function draftMemoirPart(opportunityId: string, title: string, current: string, notes: string): Promise<{ ok: true; text: string } | { ok: false; error: string }> {
  const parsed = PartInput.safeParse({ opportunityId, title, current, notes });
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Demande invalide." };
  const session = await getSession();
  if (!session?.activeCompany) return { ok: false, error: "Connectez-vous avec votre entreprise." };
  if (!(await rateLimit("memoir-part", 15, 3600)) || !(await rateLimit("memoir-part-day", 30, 86_400)))
    return { ok: false, error: "Vous avez beaucoup utilisé l'assistant aujourd'hui. Réessayez un peu plus tard." };
  const companyId = session.activeCompany.company.id;
  const db = await createClient();
  const [{ data: o }, { data: profile }, { data: co }] = await Promise.all([
    db.from("opportunities").select("title, origin, external_buyer_name, response_deadline, city, department_code, description, criteria, constraints").eq("id", parsed.data.opportunityId).maybeSingle(),
    db.from("company_profiles").select("description, references_text, certifications, employees_range, founded_year").eq("company_id", companyId).maybeSingle(),
    db.from("companies").select("name").eq("id", companyId).maybeSingle(),
  ]);
  if (!o) return { ok: false, error: "Offre introuvable." };
  const { data: stored } = await createAdminClient().from("tender_briefs").select("content").eq("opportunity_id", parsed.data.opportunityId).maybeSingle();
  const brief = BriefSchema.safeParse(stored?.content);
  try {
    const context = await buildAssistantContext({
      opportunity: {
        title: o.title,
        buyer: o.origin === "EXTERNAL" ? o.external_buyer_name : "Entreprise inscrite sur LinkProB2B",
        deadline: o.response_deadline,
        place: [o.city, o.department_code ? `(${o.department_code})` : null].filter(Boolean).join(" ") || null,
        description: o.description,
        criteria: o.criteria,
        constraints: o.constraints,
        budget: null,
      },
      sources: [],
      brief: brief.success ? brief.data : null,
      company: {
        name: co?.name ?? session.activeCompany.company.name,
        description: profile?.description ?? null,
        references: profile?.references_text ?? null,
        certifications: profile?.certifications ?? [],
        employees: profile?.employees_range ?? null,
        founded: profile?.founded_year ?? null,
      },
      stage: "RESPONSE_PREPARING",
    });
    const text = await writeMemoirPart(context, { title: parsed.data.title, current: parsed.data.current, notes: parsed.data.notes });
    return text ? { ok: true, text } : { ok: false, error: "L'assistant n'est pas disponible pour le moment. Réessayez dans quelques minutes." };
  } catch (e) {
    logServerError("memoir part", e);
    return { ok: false, error: "L'assistant n'a pas pu rédiger. Réessayez dans quelques minutes." };
  }
}

/** Première proposition de toutes les rubriques du mémoire (gratuit, limité). Rien n'est enregistré : la personne relit et modifie. */
/** Contexte commun aux propositions de mémoire : l'offre (avis, fiche synthèse), l'entreprise, la personne inscrite. */
async function memoirContext(opportunityId: string): Promise<{ ok: true; context: string; me: { name: string | null; role: string | null } } | { ok: false; error: string }> {
  const session = await getSession();
  if (!session?.activeCompany) return { ok: false, error: "Connectez-vous avec votre entreprise." };
  const companyId = session.activeCompany.company.id;
  const db = await createClient();
  const [{ data: o }, { data: profile }, { data: co }, { data: dc }] = await Promise.all([
    db.from("opportunities").select("title, origin, external_buyer_name, response_deadline, city, department_code, description, criteria, constraints").eq("id", opportunityId).maybeSingle(),
    db.from("company_profiles").select("description, references_text, certifications, employees_range, founded_year").eq("company_id", companyId).maybeSingle(),
    db.from("companies").select("name").eq("id", companyId).maybeSingle(),
    db.from("company_dc_info").select("legal_rep_name, legal_rep_role, signatory_name, signatory_role").eq("company_id", companyId).maybeSingle(),
  ]);
  if (!o) return { ok: false, error: "Offre introuvable." };
  const name = session.profile.full_name?.trim() || null;
  const role = (dc?.signatory_name && name && dc.signatory_name.trim() === name ? dc.signatory_role : null) ?? (dc?.legal_rep_name && name && dc.legal_rep_name.trim() === name ? dc.legal_rep_role : null) ?? null;
  const admin = createAdminClient();
  const [{ data: stored }, { data: srcs }] = await Promise.all([
    admin.from("tender_briefs").select("content").eq("opportunity_id", opportunityId).maybeSingle(),
    admin.from("opportunity_sources").select("original_url").eq("opportunity_id", opportunityId),
  ]);
  const brief = BriefSchema.safeParse(stored?.content);
  const context = await buildAssistantContext({
    opportunity: {
      title: o.title,
      buyer: o.origin === "EXTERNAL" ? o.external_buyer_name : "Entreprise inscrite sur LinkProB2B",
      deadline: o.response_deadline,
      place: [o.city, o.department_code ? `(${o.department_code})` : null].filter(Boolean).join(" ") || null,
      description: o.description,
      criteria: o.criteria,
      constraints: o.constraints,
      budget: null,
    },
    sources: (srcs ?? []).map((x) => x.original_url).filter((u): u is string => Boolean(u)),
    brief: brief.success ? brief.data : null,
    company: {
      name: co?.name ?? session.activeCompany.company.name,
      description: profile?.description ?? null,
      references: profile?.references_text ?? null,
      certifications: profile?.certifications ?? [],
      employees: profile?.employees_range ?? null,
      founded: profile?.founded_year ?? null,
    },
    stage: "RESPONSE_PREPARING",
  });
  return { ok: true, context, me: { name, role } };
}

export async function suggestMemoirData(opportunityId: string): Promise<{ ok: true; data: MemoirSuggestion; me: { name: string | null; role: string | null } } | { ok: false; error: string }> {
  if (!z.uuid().safeParse(opportunityId).success) return { ok: false, error: "Demande invalide." };
  if (!(await getSession())?.activeCompany) return { ok: false, error: "Connectez-vous avec votre entreprise." };
  if (!(await rateLimit("memoir-fill", 6, 3600)) || !(await rateLimit("memoir-fill-day", 15, 86_400)))
    return { ok: false, error: "Vous avez beaucoup utilisé les propositions aujourd'hui. Réessayez un peu plus tard." };
  try {
    const c = await memoirContext(opportunityId);
    if (!c.ok) return c;
    const data = await suggestMemoir(c.context);
    return data ? { ok: true, data, me: c.me } : { ok: false, error: "Les propositions ne sont pas disponibles pour le moment. Vous pouvez remplir vous-même." };
  } catch (e) {
    logServerError("memoir suggest", e);
    return { ok: false, error: "Les propositions ne sont pas disponibles pour le moment. Vous pouvez remplir vous-même." };
  }
}

/** Une partie du mémoire complet (n = 1 à 9), rédigée à partir de l'offre, de l'entreprise et des rubriques remplies. */
export async function writeFullMemoirPart(opportunityId: string, n: number, rubriques: string): Promise<{ ok: true; text: string } | { ok: false; error: string }> {
  if (!z.uuid().safeParse(opportunityId).success || !Number.isInteger(n) || n < 1 || n > MEMOIR_PARTS.length || typeof rubriques !== "string" || rubriques.length > 40000)
    return { ok: false, error: "Demande invalide." };
  if (!(await getSession())?.activeCompany) return { ok: false, error: "Connectez-vous avec votre entreprise." };
  // 9 parties par mémoire : environ 4 mémoires complets par jour
  if (n === 1 && !(await rateLimit("memoir-full-day", 4, 86_400))) return { ok: false, error: "Vous avez déjà rédigé plusieurs mémoires complets aujourd'hui. Réessayez demain." };
  if (!(await rateLimit("memoir-part", 40, 3600))) return { ok: false, error: "Trop de demandes. Réessayez dans un moment." };
  try {
    const c = await memoirContext(opportunityId);
    if (!c.ok) return c;
    const text = await writeMemoirPartText(c.context, rubriques, n, c.me);
    return text ? { ok: true, text } : { ok: false, error: "La rédaction n'est pas disponible pour le moment. Réessayez." };
  } catch (e) {
    logServerError("memoir part", e);
    return { ok: false, error: "La rédaction n'est pas disponible pour le moment. Réessayez." };
  }
}
