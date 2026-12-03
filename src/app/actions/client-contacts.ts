"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getSession } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { rateLimit } from "@/lib/rate-limit";
import { isStatus, parseContactsCsv } from "@/lib/client-contacts";

type Result = { ok: true; message?: string } | { ok: false; error: string };
const PATH = "/dashboard/prospection/contacts";

async function ctx() {
  const session = await getSession();
  if (!session?.activeCompany) return null;
  return { companyId: session.activeCompany.company.id, userId: session.userId, db: await createClient() };
}

const Contact = z.object({
  name: z.string().trim().max(200).optional(),
  email: z.union([z.literal(""), z.email("E-mail invalide.")]).optional(),
  phone: z.string().trim().max(40).optional(),
  organization: z.string().trim().max(200).optional(),
  city: z.string().trim().max(120).optional(),
  notes: z.string().trim().max(4000).optional(),
});
const blank = (s?: string) => (s && s.trim() ? s.trim() : null);

export async function addContact(input: z.input<typeof Contact>): Promise<Result> {
  const c = await ctx();
  if (!c) return { ok: false, error: "Connectez-vous avec votre entreprise." };
  const p = Contact.safeParse(input);
  if (!p.success) return { ok: false, error: p.error.issues[0]?.message ?? "Contact invalide." };
  const d = p.data;
  if (!blank(d.name) && !blank(d.email) && !blank(d.organization) && !blank(d.phone)) return { ok: false, error: "Indiquez au moins un nom, un e-mail, une entreprise ou un téléphone." };
  const { error } = await c.db.from("client_contacts").insert({
    company_id: c.companyId,
    name: blank(d.name),
    email: blank(d.email)?.toLowerCase() ?? null,
    phone: blank(d.phone),
    organization: blank(d.organization),
    city: blank(d.city),
    notes: blank(d.notes),
    created_by: c.userId,
  });
  if (error) return { ok: false, error: error.code === "23505" ? "Ce contact existe déjà (même e-mail)." : "Enregistrement impossible. Réessayez." };
  revalidatePath(PATH);
  return { ok: true };
}

export async function updateContact(id: string, patch: { status?: string; notes?: string; next_action_on?: string | null }): Promise<Result> {
  const c = await ctx();
  if (!c || !z.uuid().safeParse(id).success) return { ok: false, error: "Connectez-vous avec votre entreprise." };
  const upd: { status?: string; notes?: string | null; next_action_on?: string | null; updated_at: string } = { updated_at: new Date().toISOString() };
  if (patch.status !== undefined) {
    if (!isStatus(patch.status)) return { ok: false, error: "Statut inconnu." };
    upd.status = patch.status;
  }
  if (patch.notes !== undefined) upd.notes = patch.notes.slice(0, 4000) || null;
  if (patch.next_action_on !== undefined) {
    if (patch.next_action_on && !/^\d{4}-\d{2}-\d{2}$/.test(patch.next_action_on)) return { ok: false, error: "Date invalide." };
    upd.next_action_on = patch.next_action_on || null;
  }
  const { error } = await c.db.from("client_contacts").update(upd).eq("id", id).eq("company_id", c.companyId);
  if (error) return { ok: false, error: "Enregistrement impossible. Réessayez." };
  revalidatePath(PATH);
  return { ok: true };
}

export async function deleteContact(id: string): Promise<Result> {
  const c = await ctx();
  if (!c || !z.uuid().safeParse(id).success) return { ok: false, error: "Connectez-vous avec votre entreprise." };
  const { error } = await c.db.from("client_contacts").delete().eq("id", id).eq("company_id", c.companyId);
  if (error) return { ok: false, error: "Suppression impossible." };
  revalidatePath(PATH);
  return { ok: true };
}

/** Import d'un fichier CSV : les contacts déjà présents (même e-mail) sont ignorés, rien n'est écrasé. */
export async function importContacts(csv: string): Promise<Result> {
  const c = await ctx();
  if (!c) return { ok: false, error: "Connectez-vous avec votre entreprise." };
  if (csv.length > 2_000_000) return { ok: false, error: "Fichier trop gros (2 000 contacts au plus)." };
  if (!(await rateLimit("contacts-import", 10, 3600))) return { ok: false, error: "Trop d'imports. Réessayez dans une heure." };
  const { contacts, skipped } = parseContactsCsv(csv);
  if (!contacts.length) return { ok: false, error: "Aucun contact trouvé. La 1re ligne doit contenir les titres des colonnes (Nom, E-mail, Téléphone, Entreprise, Ville)." };
  const { data: existing } = await c.db.from("client_contacts").select("email").eq("company_id", c.companyId).not("email", "is", null);
  const known = new Set((existing ?? []).map((e) => (e.email ?? "").toLowerCase()));
  const rows = contacts
    .filter((x) => !x.email || !known.has(x.email))
    .map((x) => ({ ...x, company_id: c.companyId, source: "IMPORT", created_by: c.userId }));
  const already = contacts.length - rows.length;
  for (let i = 0; i < rows.length; i += 500) {
    const { error } = await c.db.from("client_contacts").insert(rows.slice(i, i + 500));
    if (error) return { ok: false, error: "Import interrompu. Réessayez." };
  }
  revalidatePath(PATH);
  const parts = [`${rows.length} contact${rows.length > 1 ? "s" : ""} ajouté${rows.length > 1 ? "s" : ""}`];
  if (already) parts.push(`${already} déjà présent${already > 1 ? "s" : ""}`);
  if (skipped) parts.push(`${skipped} ligne${skipped > 1 ? "s" : ""} ignorée${skipped > 1 ? "s" : ""} (vide ou en double)`);
  return { ok: true, message: parts.join(" · ") };
}
