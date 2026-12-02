"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAdmin } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { sendEmail } from "@/lib/email/send";
import { renderEmail } from "@/lib/email/templates";
import { calendarLinks, fmtParis, kindLabel, parisToUtc } from "@/lib/meetings";
import { logServerError } from "@/lib/errors";

const Input = z.object({
  email: z.email("E-mail du client invalide."),
  name: z.string().trim().max(120).optional(),
  date: z.string(),
  time: z.string(),
  duration: z.coerce.number().int().min(5).max(240),
  kind: z.enum(["TEAMS", "GOOGLE_MEET", "TELEPHONE"]),
  link: z.string().trim().max(1000).optional(),
  topic: z.string().trim().min(3, "Indiquez l'objet du rendez-vous.").max(160),
  message: z.string().trim().max(2000).optional(),
});

/** Fixe un rendez-vous avec un client et lui envoie l'invitation par e-mail (envoi décidé par l'administrateur). */
export async function scheduleMeeting(input: z.input<typeof Input>): Promise<{ ok: true } | { ok: false; error: string }> {
  const session = await requireAdmin();
  const p = Input.safeParse(input);
  if (!p.success) return { ok: false, error: p.error.issues[0]?.message ?? "Rendez-vous invalide." };
  const d = p.data;
  const start = parisToUtc(d.date, d.time);
  if (!start) return { ok: false, error: "Date ou heure invalide." };
  if (start.getTime() < Date.now() - 5 * 60_000) return { ok: false, error: "Cette date est déjà passée." };
  if (d.kind !== "TELEPHONE" && !/^https:\/\/\S+$/.test(d.link ?? "")) return { ok: false, error: `Collez le lien de la réunion ${kindLabel(d.kind)} (il commence par https://).` };

  const admin = createAdminClient();
  const { data: user } = await admin.from("users").select("id, full_name").ilike("email", d.email).maybeSingle();
  const first = d.name?.split(" ")[0] || user?.full_name?.split(" ")[0] || null;
  const when = fmtParis(start);
  const where = d.kind === "TELEPHONE" ? (d.link ? `Par téléphone : ${d.link}` : "Par téléphone : nous vous appelons") : `${kindLabel(d.kind)} : ${d.link}`;
  const details = [d.topic, d.message ?? "", where].filter(Boolean).join("\n\n");
  const cal = calendarLinks({ title: `LinkProB2B · ${d.topic}`, start, minutes: d.duration, details, location: d.kind === "TELEPHONE" ? "Téléphone" : (d.link ?? "") });

  const { html, text } = renderEmail({
    kicker: "Rendez-vous",
    hero: "reunion",
    title: `Rendez-vous ${when.replace(/^\w/, (c) => c.toUpperCase())}`,
    paragraphs: [
      first ? `Bonjour ${first},` : "Bonjour,",
      `Voici la confirmation de notre rendez-vous : ${d.topic}.`,
      `Quand : ${when} (heure de Paris), durée ${d.duration} minutes.`,
      d.kind === "TELEPHONE" ? (d.link ? `Comment : par téléphone, au ${d.link}.` : "Comment : par téléphone, nous vous appelons à l'heure prévue.") : `Comment : en visio ${kindLabel(d.kind)}, avec le bouton ci-dessous (aucune installation nécessaire depuis un ordinateur).`,
      ...(d.message ? [d.message] : []),
      `Ajouter à votre agenda : Google (${cal.google}) ou Outlook (${cal.outlook}).`,
      "Un empêchement ? Répondez simplement à cet e-mail.",
    ],
    cta: d.kind === "TELEPHONE" ? undefined : { label: `Rejoindre la réunion ${kindLabel(d.kind)}`, url: d.link! },
    footer: "Vous recevez cet e-mail car un rendez-vous a été fixé avec vous par l'équipe LinkProB2B.",
  });
  const r = await sendEmail({ to: d.email, subject: `Rendez-vous LinkProB2B · ${when}`, html, text, fromName: "LinkProB2B", bulk: true });
  // Copie à l'administrateur : il voit exactement ce que le client a reçu
  if (r.status === "SENT" && session.email && session.email.toLowerCase() !== d.email.toLowerCase())
    await sendEmail({ to: session.email, subject: `[Copie envoyée à ${d.email}] Rendez-vous LinkProB2B · ${when}`, html, text, fromName: "LinkProB2B", bulk: true }).catch(() => null);
  const { error } = await admin.from("client_meetings").insert({
    user_id: user?.id ?? null,
    email: d.email.toLowerCase(),
    name: d.name || null,
    starts_at: start.toISOString(),
    duration_min: d.duration,
    kind: d.kind,
    link: d.link || null,
    topic: d.topic,
    message: d.message || null,
    status: r.status === "SENT" ? "SENT" : "FAILED",
    error: r.status === "SENT" ? null : (r.error ?? r.status),
    created_by: session.userId,
  });
  if (error) logServerError("meeting save", error);
  revalidatePath("/admin/rendez-vous");
  return r.status === "SENT" ? { ok: true } : { ok: false, error: `L'e-mail n'est pas parti : ${r.error ?? r.status}` };
}
