"use server";

import { cookies } from "next/headers";
import { createAdminClient } from "@/lib/supabase/admin";
import { rateLimit } from "@/lib/rate-limit";
import { logServerError } from "@/lib/errors";
import { flushEmailsAfterResponse } from "@/lib/email/flush";
import { OUTREACH_COOKIE, outreachVisitor, track } from "@/lib/outreach/tracking";
import { companyContactSchema, parseForm, type ActionResult } from "@/lib/validation";
import { guestCanContact } from "@/lib/outreach/guest";
import { RETURN_LINK, returnParagraphs, toReturn } from "@/lib/campaign-returns";
import { callScript } from "@/lib/campaign-returns-text";

const inTwoDays = () => new Date(Date.now() + 2 * 86_400_000).toISOString();

const SENT = "Votre message a été transmis. L'entreprise vous répondra directement par e-mail.";

/**
 * Message à une entreprise inscrite, sans création de compte. Réservé aux visiteurs arrivés depuis
 * un e-mail de présentation de CETTE entreprise (cookie signé du parcours). Anti-robot, limitation
 * de débit, un seul envoi par adresse et par entreprise sur 24 h.
 */
export async function contactCompanyAsGuest(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const parsed = parseForm(companyContactSchema, fd);
  if (!parsed.success) {
    if (parsed.result.fieldErrors?.website) return { ok: true, message: SENT };
    return parsed.result;
  }
  const d = parsed.data;
  const visitor = await outreachVisitor((await cookies()).get(OUTREACH_COOKIE)?.value);
  if (!visitor || !(await guestCanContact(visitor, d.companyId))) return { ok: false, error: "Connectez-vous ou créez un compte gratuit pour écrire à cette entreprise." };
  if (!(await rateLimit("company-contact", 5, 3600))) return { ok: false, error: "Trop de messages envoyés. Réessayez dans une heure." };

  const db = createAdminClient();
  const { data: c } = await db.from("companies").select("id, name, slug, status").eq("id", d.companyId).maybeSingle();
  if (!c || c.status !== "ACTIVE") return { ok: false, error: "Cette entreprise ne peut pas recevoir de message pour le moment." };

  const { count: already } = await db
    .from("company_contacts")
    .select("id", { count: "exact", head: true })
    .eq("company_id", c.id)
    .eq("email", d.email)
    .gte("created_at", new Date(Date.now() - 86_400_000).toISOString());
  if (already) return { ok: true, message: SENT };

  const { data: members } = await db.from("company_members").select("user_id").eq("company_id", c.id);
  const ids = (members ?? []).map((m) => m.user_id);
  const { data: users } = ids.length ? await db.from("users").select("id, email").in("id", ids) : { data: [] };
  const to = (users ?? []).filter((u) => u.email);
  if (!to.length) {
    logServerError("company contact", new Error(`Entreprise ${c.id} sans membre joignable`));
    return { ok: false, error: "Le message n'a pas pu être transmis. Réessayez plus tard." };
  }

  const { error } = await db.from("company_contacts").insert({
    company_id: c.id,
    name: d.name,
    company: d.company,
    email: d.email,
    phone: d.phone ?? null,
    message: d.message,
    outreach_recipient_id: visitor.id,
    kind: "MESSAGE",
    remind_at: inTwoDays(),
  });
  if (error) {
    logServerError("company contact", error);
    return { ok: false, error: "Le message n'a pas pu être transmis. Réessayez plus tard." };
  }

  const contact = [`${d.name} — ${d.company}`, `E-mail : ${d.email}`, d.phone ? `Téléphone : ${d.phone}` : null].filter(Boolean).join(" · ");
  await db.from("email_outbox").insert(
    to.map((u) => ({
      user_id: u.id,
      to_email: u.email!,
      template: "campaign_return",
      subject: `Nouveau contact pour ${c.name} : ${d.company.slice(0, 80)}`,
      payload: {
        type: "campaign_return",
        title: "Une entreprise contactée par votre campagne vous écrit",
        paragraphs: [
          `${d.company} a découvert ${c.name} grâce à votre campagne de prospection et vous a écrit :`,
          `« ${d.message} »`,
          contact,
          `Répondez-lui directement par e-mail à ${d.email}${d.phone ? ` ou par téléphone au ${d.phone}` : ""}.`,
        ],
        link: RETURN_LINK,
      },
    })),
  );
  await track(visitor, "CONVERSION", { meta: { kind: "company_contact", company: c.id } });
  flushEmailsAfterResponse();
  return { ok: true, message: SENT };
}

/**
 * Intérêt en un clic depuis la fiche d'une entreprise (visiteur arrivé par l'e-mail de présentation de CETTE
 * entreprise) : « Je souhaite être mis en relation » (coordonnées transmises, avec accord explicite) ou
 * « Cela pourrait m'intéresser plus tard » (rien n'est transmis, simplement noté pour le suivi de la campagne).
 * Réutilise le carnet des contacts reçus (company_contacts), la file d'e-mails et le suivi des campagnes.
 */
export async function expressInterestAsGuest(companyId: string, kind: "now" | "later", consent: boolean): Promise<ActionResult> {
  const visitor = await outreachVisitor((await cookies()).get(OUTREACH_COOKIE)?.value);
  if (!visitor || !(await guestCanContact(visitor, companyId))) return { ok: false, error: "Ce lien n'est plus valable. Créez un compte gratuit pour contacter cette entreprise." };
  if (!(await rateLimit("company-interest", 10, 3600))) return { ok: false, error: "Trop de demandes. Réessayez dans une heure." };
  const db = createAdminClient();
  const [{ data: c }, { data: prospect }] = await Promise.all([
    db.from("companies").select("id, name, status").eq("id", companyId).maybeSingle(),
    db.from("outreach_prospects").select("name, city, activity, naf_label, phone").eq("id", visitor.prospect_id).maybeSingle(),
  ]);
  if (!c || c.status !== "ACTIVE") return { ok: false, error: "Cette entreprise ne peut pas être contactée pour le moment." };
  const who = prospect?.name ?? "Une entreprise";

  if (kind === "later") {
    await track(visitor, "CONVERSION", { meta: { kind: "interest_later", company: c.id } });
    return { ok: true, message: `C'est noté. ${c.name} ne recevra pas vos coordonnées : vous pourrez revenir sur cette fiche quand vous le souhaitez.` };
  }
  // Mise en relation : l'accord du visiteur est obligatoire avant toute transmission de ses coordonnées
  if (!consent) return { ok: false, error: `Cochez la case pour accepter que vos coordonnées soient transmises à ${c.name}.` };
  const email = visitor.email?.trim().toLowerCase();
  if (!email) return { ok: false, error: "Ce lien n'est plus valable. Créez un compte gratuit pour contacter cette entreprise." };
  const DONE = `Votre demande est transmise à ${c.name}, qui vous contactera à l'adresse ${email}.`;
  const { count: already } = await db
    .from("company_contacts")
    .select("id", { count: "exact", head: true })
    .eq("company_id", c.id)
    .eq("email", email)
    .gte("created_at", new Date(Date.now() - 7 * 86_400_000).toISOString());
  if (already) return { ok: true, message: DONE };

  const { data: members } = await db.from("company_members").select("user_id").eq("company_id", c.id);
  const ids = (members ?? []).map((m) => m.user_id);
  const { data: users } = ids.length ? await db.from("users").select("id, email").in("id", ids) : { data: [] };
  const to = (users ?? []).filter((u) => u.email);
  if (!to.length) return { ok: false, error: "La demande n'a pas pu être transmise. Réessayez plus tard." };

  const { data: row, error } = await db
    .from("company_contacts")
    .insert({
      company_id: c.id,
      name: who.slice(0, 120),
      company: who.slice(0, 160),
      email,
      phone: prospect?.phone?.slice(0, 30) ?? null,
      message: "Demande de mise en relation (bouton « Je souhaite être mis en relation » de votre fiche).",
      outreach_recipient_id: visitor.id,
      kind: "INTRO",
      activity: prospect?.activity ?? prospect?.naf_label ?? null,
      city: prospect?.city ?? null,
      remind_at: inTwoDays(),
    })
    .select("id, kind, company, activity, city, email, phone, message, created_at")
    .single();
  if (error || !row) {
    logServerError("company interest", error);
    return { ok: false, error: "La demande n'a pas pu être transmise. Réessayez plus tard." };
  }
  await db.from("email_outbox").insert(
    to.map((u) => ({
      user_id: u.id,
      to_email: u.email!,
      template: "campaign_return",
      subject: `${who.slice(0, 80)} souhaite être mis en relation avec ${c.name}`,
      payload: {
        type: "campaign_return",
        title: "Une entreprise demande à être mise en relation avec vous",
        paragraphs: [
          `${who} a découvert ${c.name} grâce à votre campagne de visibilité et a accepté que ses coordonnées vous soient transmises.`,
          ...returnParagraphs(toReturn(row)),
          `Que dire au téléphone ? « ${callScript("INTRO", c.name)} »`,
          "Le plus efficace : la contacter aujourd'hui, tant que l'échange est récent.",
        ],
        link: RETURN_LINK,
      },
    })),
  );
  // Notification dans l'espace du client (en plus de l'e-mail)
  await db.from("notifications").insert(
    to.map((u) => ({ user_id: u.id, type: "company_introduction", title: `${who.slice(0, 80)} demande une mise en relation`, body: `Contact : ${email}`, link: RETURN_LINK })),
  );
  await track(visitor, "CONVERSION", { meta: { kind: "introduction", company: c.id } });
  flushEmailsAfterResponse();
  return { ok: true, message: DONE };
}
