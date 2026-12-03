/**
 * Délégation de pouvoir de signature pour les marchés publics. Pas de formulaire officiel : document établi
 * selon les mentions habituellement attendues (délégant et délégataire identifiés, objet limité, durée,
 * signatures des deux parties, pièces d'identité à joindre). Utile seulement quand la personne qui signe
 * n'est pas le représentant légal. Aucune mention du site. Fonctions pures (testées).
 */
export type Delegation = {
  company: string; siret: string; address: string; registry: string; headOffice: string; from: string;
  repName: string; repRole: string;
  delegateName: string; delegateRole: string;
  scope: "consultation" | "all";
  until: string;
  place: string; date: string;
  repSignature?: string | null; delegateSignature?: string | null;
};
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const f = (s?: string | null) => (s ?? "").trim();
const SIG = /^data:image\/png;base64,[A-Za-z0-9+/=]+$/;
const sig = (s?: string | null) => (s && SIG.test(s) && s.length < 400_000 ? `<img src="${s}" alt="Signature" width="200" height="72" style="width:200px;height:72px">` : "<br><br><br>");

export function delegationMissing(d: Delegation): string[] {
  const m: string[] = [];
  if (!f(d.repName) || !f(d.repRole)) m.push("Nom et fonction du représentant légal (gérant, président…)");
  if (!f(d.delegateName) || !f(d.delegateRole)) m.push("Nom et fonction de la personne qui reçoit le pouvoir");
  if (f(d.repName) && f(d.repName).toLowerCase() === f(d.delegateName).toLowerCase()) m.push("Le représentant légal et la personne qui reçoit le pouvoir doivent être deux personnes différentes");
  if (!/^\d{14}$/.test(f(d.siret).replace(/\s+/g, ""))) m.push("SIRET de l'entreprise (14 chiffres)");
  if (!f(d.from) || !f(d.until)) m.push("Durée de la délégation (du … au …)");
  if (!d.repSignature || !d.delegateSignature) m.push("Les deux signatures");
  return m;
}

export function delegationDocument(d: Delegation, t: { title: string; buyer: string | null; reference: string | null }): string {
  const objet =
    d.scope === "consultation"
      ? `« ${esc(t.title)} »${t.buyer ? ` lancée par ${esc(t.buyer)}` : ""}${t.reference ? ` (référence ${esc(t.reference)})` : ""}`
      : "toutes les procédures de marchés publics auxquelles la société se porte candidate";
  return `<html><head><meta charset="utf-8"><title>Délégation de pouvoir de signature</title><style>*{-webkit-print-color-adjust:exact;print-color-adjust:exact}</style></head><body style="font-family:Arial,sans-serif;font-size:10.5pt;line-height:1.55;color:#111;margin:0">
<div style="height:8px;background:#1e3a5f;margin:0 0 18px"></div>
<p style="margin:0;color:#334155">${esc(f(d.company))}<br>${esc(f(d.address))}<br>SIRET ${esc(f(d.siret).replace(/\s+/g, ""))}</p>
<h1 style="text-align:center;font-size:20pt;color:#1e3a5f;margin:28px 0 6px">Délégation de pouvoir</h1>
<div style="width:48px;height:5px;background:#0f766e;margin:0 auto 26px;border-radius:3px"></div>
<p style="margin:0 0 4px">Je soussigné(e) <b>${esc(f(d.repName))}</b></p>
<p style="margin:0 0 4px">en qualité de <b>${esc(f(d.repRole))}</b></p>
<p style="margin:0 0 4px">de la société <b>${esc(f(d.company))}</b></p>
<p style="margin:0 0 4px">immatriculée au registre du commerce sous le numéro <b>${esc(f(d.registry) || f(d.siret).replace(/\s+/g, "").slice(0, 9))}</b></p>
<p style="margin:0 0 4px">et dont le siège social est situé <b>${esc(f(d.headOffice) || f(d.address))}</b></p>
<p style="margin:0 0 4px">déclare donner tous les pouvoirs à <b>${esc(f(d.delegateName))}</b>, <b>${esc(f(d.delegateRole))}</b></p>
<p style="margin:0 0 4px">pour me représenter, agir au nom et pour le compte de <b>${esc(f(d.company))}</b></p>
<p style="margin:0 0 4px">dans le cadre de ${d.scope === "consultation" ? "la procédure" : ""} <b>${objet}</b></p>
<p style="margin:0 0 14px">pour répondre aux questions, signer et présenter tous les documents utiles.</p>
<p>Cette délégation de pouvoir est valable du <b>${esc(f(d.from))}</b> au <b>${esc(f(d.until))}</b>.</p>
<table style="width:100%;margin-top:30px"><tr><td>Fait à : <b>${esc(f(d.place))}</b></td><td style="text-align:right">Le : <b>${esc(f(d.date))}</b></td></tr></table>
<table style="width:100%;margin-top:18px;border-collapse:collapse"><tr>
<td style="width:50%;vertical-align:top;padding-right:12px"><b>Bon pour pouvoir</b><br>${esc(f(d.repName))}, ${esc(f(d.repRole))}<br><i style="color:#64748b">(nom, prénom, fonction, tampon et signature)</i><br>${sig(d.repSignature)}</td>
<td style="width:50%;vertical-align:top"><b>Bon pour acceptation</b><br>${esc(f(d.delegateName))}, ${esc(f(d.delegateRole))}<br><i style="color:#64748b">(nom, prénom, fonction, signature)</i><br>${sig(d.delegateSignature)}</td>
</tr></table>
</body></html>`;
}
