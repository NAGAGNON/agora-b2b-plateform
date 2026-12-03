import "server-only";
import type { Db, PresentedCompany } from "@/lib/outreach/data";
import { sendEmail } from "@/lib/email/send";
import { escapeHtml } from "@/lib/email/escape";
import { logServerError } from "@/lib/errors";

/** Adresse du client (personne qui a demandé la campagne « Visibilité »), pour la copie et la réponse. */
export async function boostClientEmail(db: Db, boostId: string | null): Promise<string | null> {
  if (!boostId) return null;
  const { data: b } = await db.from("visibility_boosts").select("requested_by").eq("id", boostId).maybeSingle();
  if (!b?.requested_by) return null;
  const { data: u } = await db.from("users").select("email").eq("id", b.requested_by).maybeSingle();
  const e = u?.email?.trim().toLowerCase();
  return e && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) ? e : null;
}

/**
 * Copie séparée envoyée au client après chaque présentation partie : sans pixel ni lien suivi, pour que
 * ses propres ouvertures ne faussent pas le suivi des prospects (et sans lien de désinscription du prospect).
 */
export async function sendClientCopy(p: {
  to: string;
  recipientId: string;
  subject: string;
  presented: string;
  prospect: { name: string; city: string | null; activity: string | null; email: string };
}) {
  let c: Partial<PresentedCompany> = {};
  try {
    c = JSON.parse(p.presented) as PresentedCompany;
  } catch {}
  const where = [p.prospect.city, p.prospect.activity].filter(Boolean).join(" · ");
  const lines = [
    `Copie de l'e-mail envoyé de votre part à ${p.prospect.name}${where ? ` (${where})` : ""}.`,
    `Adresse du destinataire : ${p.prospect.email}`,
    `Objet : ${p.subject}`,
    "",
    c.headline ?? c.name ?? "",
    ...(c.points ?? []).map((x) => `• ${x}`),
    c.description ?? "",
    "",
    "Le destinataire peut vous répondre directement : votre adresse est indiquée en réponse.",
    "Suivi (envois, ouvertures, réponses) : votre espace LinkPro B2B, rubrique Visibilité.",
  ].filter((l, i, a) => !(l === "" && a[i - 1] === ""));
  const html = `<div style="font-family:Arial,sans-serif;font-size:14px;line-height:22px;color:#334155">
<p style="margin:0 0 12px;font-weight:bold;color:#0f2742">Copie de l'e-mail envoyé de votre part à ${escapeHtml(p.prospect.name)}${where ? ` (${escapeHtml(where)})` : ""}</p>
<p style="margin:0 0 4px">Adresse du destinataire : ${escapeHtml(p.prospect.email)}</p>
<p style="margin:0 0 14px">Objet : ${escapeHtml(p.subject)}</p>
<div style="border-left:3px solid #14b8a6;padding:8px 14px;background:#f8fafc">
${c.headline || c.name ? `<p style="margin:0 0 8px;font-weight:bold">${escapeHtml(c.headline ?? c.name ?? "")}</p>` : ""}
${(c.points ?? []).length ? `<ul style="margin:0 0 8px;padding-left:18px">${(c.points ?? []).map((x) => `<li>${escapeHtml(x)}</li>`).join("")}</ul>` : ""}
${c.description ? `<p style="margin:0">${escapeHtml(c.description)}</p>` : ""}
</div>
<p style="margin:14px 0 0;font-size:13px;color:#64748b">Le destinataire peut vous répondre directement : votre adresse est indiquée en réponse. Suivi des envois, ouvertures et réponses : votre espace LinkPro B2B, rubrique Visibilité.</p>
</div>`;
  const r = await sendEmail({ to: p.to, subject: `Copie : ${p.subject}`, html, text: lines.join("\n"), idempotencyKey: `outreach-copy-${p.recipientId}`, bulk: true });
  if (r.status === "FAILED") logServerError("outreach.clientCopy", new Error(`${p.recipientId} : ${r.error ?? "échec"}`));
}
