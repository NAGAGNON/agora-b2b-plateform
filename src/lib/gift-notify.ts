import "server-only";
import { reportRecipients } from "@/lib/daily-report-email";
import { button, facts, note, paragraph, shell } from "@/lib/email/design";
import { sendEmail } from "@/lib/email/send";
import { logServerError } from "@/lib/errors";
import { siteUrl } from "@/lib/seo";
import { createAdminClient } from "@/lib/supabase/admin";

export type GiftNotice = { company: string; city: string | null; person: string | null; email: string; phone: string | null; mode: "NEW" | "KEEP"; total: number; userId: string; at: Date };

/** E-mail à l'équipe : un client a cliqué pour profiter de la réduction de Noël (données enregistrées uniquement). */
export function renderGiftNotice(n: GiftNotice, base: string): { subject: string; html: string; text: string } {
  const subject = `Cadeau de Noël : ${n.company} veut la réduction`;
  const when = n.at.toLocaleString("fr-FR", { timeZone: "Europe/Paris", dateStyle: "full", timeStyle: "short" });
  const meaning =
    n.mode === "KEEP"
      ? "Sa campagne actuelle continue jusqu'au 14 janvier. La suivante sera à moitié prix : c'est un client à appeler avant le lancement payant."
      : "Il n'avait pas de campagne : une première vient d'être lancée, offerte jusqu'au 14 janvier. La suivante sera à moitié prix.";
  const rows: [string, string][] = [
    ["Entreprise", n.city ? `${n.company}, ${n.city}` : n.company],
    ["Contact", n.person ?? "(nom non renseigné)"],
    ["E-mail", n.email],
    ["Téléphone", n.phone ?? "(non renseigné)"],
    ["Date", when],
    ["Réductions demandées", String(n.total)],
  ];
  const url = `${base}/admin/activite/${n.userId}`;
  const html = shell({ base, subject, preheader: meaning, title: `${n.company} veut profiter de la réduction`, body: `${paragraph(meaning)}${facts(rows)}<div style="height:22px;line-height:22px">&nbsp;</div>${button("Voir ce qu'il a fait sur le site", url)}`, signature: false, notes: note("Message envoyé à l'équipe LinkProB2B, une seule fois par entreprise.") });
  const text = [`${n.company} veut profiter de la réduction de Noël.`, meaning, "", ...rows.map(([k, v]) => `${k} : ${v}`), "", `Voir ce qu'il a fait sur le site : ${url}`].join("\n");
  return { subject, html, text };
}

/** Prévient les administrateurs au moment où un client active son cadeau. Jamais bloquant pour le client. */
export async function notifyAdminsOfGift(companyId: string, userId: string, mode: "NEW" | "KEEP"): Promise<void> {
  try {
    const db = createAdminClient();
    const [{ data: user }, { data: company }, { count }] = await Promise.all([
      db.from("users").select("email, full_name, phone, is_internal, is_demo").eq("id", userId).maybeSingle(),
      db.from("companies").select("name, city").eq("id", companyId).maybeSingle(),
      db.from("gifts").select("company_id", { count: "exact", head: true }).eq("occasion", "noel-2026"),
    ]);
    if (!user || !company || user.is_internal || user.is_demo) return;
    const msg = renderGiftNotice(
      { company: company.name, city: company.city, person: user.full_name || null, email: user.email, phone: user.phone, mode, total: count ?? 1, userId, at: new Date() },
      siteUrl(),
    );
    for (const to of await reportRecipients()) {
      const r = await sendEmail({ to, ...msg, idempotencyKey: `gift-noel-2026-${companyId}-${to}`, important: true });
      if (r.status === "FAILED") logServerError("gift notice", new Error(r.error ?? "échec d'envoi"));
    }
  } catch (e) {
    logServerError("gift notice", e);
  }
}
