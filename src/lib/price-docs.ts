/**
 * Documents de prix quand l'acheteur ne fournit pas son modèle :
 * - un devis détaillé (une ligne par prestation, totaux HT, TVA, TTC) ;
 * - un acte d'engagement reprenant les rubriques du formulaire officiel ATTRI1.
 * Fonctions pures (testées). Aucune mention du site dans les documents.
 */
export type QuoteLine = { label: string; qty: string; unit: string; price: string };
export type PriceDoc = {
  lines: QuoteLine[];
  vat: string; // taux en %, ex. « 20 »
  validity: string; // jours
  delay: string; // délai d'exécution proposé
  iban: string;
  bic: string;
  place: string;
  date: string;
};
export type PriceParty = {
  company: { name: string; siret?: string | null; street?: string | null; postal_code?: string | null; city: string | null; email?: string | null; phone?: string | null; legal_form?: string | null; signatory_name?: string | null; signatory_role?: string | null };
  tender: { title: string; buyer: string | null; reference: string | null };
};

export const emptyPrice = (city: string | null): PriceDoc => ({
  lines: [{ label: "", qty: "1", unit: "forfait", price: "" }],
  vat: "20",
  validity: "120",
  delay: "",
  iban: "",
  bic: "",
  place: city ?? "",
  date: new Date().toLocaleDateString("fr-FR"),
});

/** Nombre saisi à la française (« 1 234,50 ») ; NaN si illisible. */
export const num = (s: string) => Number(s.replace(/\s| /g, "").replace(",", "."));
export const eur = (n: number) => n.toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " €";

export function priceTotals(d: PriceDoc): { ht: number; vat: number; ttc: number } {
  const ht = d.lines.reduce((s, l) => s + (Number.isFinite(num(l.qty) * num(l.price)) ? num(l.qty) * num(l.price) : 0), 0);
  const rate = Number.isFinite(num(d.vat)) ? num(d.vat) : 0;
  const vat = Math.round(ht * rate) / 100;
  return { ht: Math.round(ht * 100) / 100, vat, ttc: Math.round((ht + vat) * 100) / 100 };
}

export function quoteMissing(d: PriceDoc, p: PriceParty): string[] {
  const m: string[] = [];
  const ok = d.lines.filter((l) => l.label.trim() && num(l.qty) > 0 && num(l.price) >= 0 && l.price.trim());
  if (!ok.length) m.push("Au moins une prestation avec quantité et prix unitaire");
  if (d.lines.some((l) => l.label.trim() && (!l.price.trim() || !Number.isFinite(num(l.price)) || !Number.isFinite(num(l.qty))))) m.push("Un prix ou une quantité illisible sur une ligne");
  if (!p.company.siret?.trim()) m.push("Votre SIRET");
  if (!d.validity.trim()) m.push("La durée de validité de l'offre");
  if (!d.place.trim() || !d.date.trim()) m.push("Le lieu et la date");
  return m;
}

export function engagementMissing(d: PriceDoc, p: PriceParty): string[] {
  const m = quoteMissing(d, p).filter((x) => !/validité/.test(x));
  if (!p.company.signatory_name?.trim()) m.push("Le nom de la personne qui signe");
  if (!d.iban.trim()) m.push("Votre IBAN (compte qui recevra les paiements)");
  return m;
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const f = (s: string | null | undefined) => esc((s ?? "").trim());
const sig = (s: string | null) => (s ? `<img src="${s}" alt="" style="height:60px;margin-top:6px">` : `<div style="height:70px"></div>`);
const head = (title: string) =>
  `<html><head><meta charset="utf-8"><title>${esc(title)}</title><style>*{-webkit-print-color-adjust:exact;print-color-adjust:exact;box-sizing:border-box}body{font-family:Arial,sans-serif;font-size:10pt;line-height:1.5;color:#1e293b;margin:0}table.t{width:100%;border-collapse:collapse;margin:8px 0}table.t th{background:#1e3a5f;color:#fff;text-align:left;padding:6px 8px;font-size:9pt}table.t td{border-bottom:1px solid #cbd5e1;padding:6px 8px;vertical-align:top}table.t td.n{text-align:right;white-space:nowrap}.sec{margin:16px 0 6px;padding:5px 10px;border-left:6px solid #0f766e;background:#eef2f7;font-weight:bold;color:#1e3a5f}.box{border:1px solid #cbd5e1;border-radius:6px;padding:10px 12px}</style></head><body><div style="height:8px;background:linear-gradient(90deg,#1e3a5f,#0f766e)"></div>`;
const address = (c: PriceParty["company"]) => [c.street, [c.postal_code, c.city].filter(Boolean).join(" ")].filter((x) => x && x.trim()).join(", ");

function linesTable(d: PriceDoc): string {
  const t = priceTotals(d);
  const rows = d.lines
    .filter((l) => l.label.trim())
    .map((l, i) => {
      const total = num(l.qty) * num(l.price);
      return `<tr><td>${i + 1}</td><td>${f(l.label)}</td><td class="n">${f(l.qty)}</td><td>${f(l.unit)}</td><td class="n">${Number.isFinite(num(l.price)) ? eur(num(l.price)) : ""}</td><td class="n">${Number.isFinite(total) ? eur(total) : ""}</td></tr>`;
    })
    .join("");
  return `<table class="t"><thead><tr><th>N°</th><th>Désignation de la prestation</th><th>Qté</th><th>Unité</th><th>Prix unitaire HT</th><th>Total HT</th></tr></thead><tbody>${rows}</tbody></table>
<table style="margin-left:auto;border-collapse:collapse;min-width:260px"><tr><td style="padding:4px 8px">Total HT</td><td style="padding:4px 8px;text-align:right"><b>${eur(t.ht)}</b></td></tr><tr><td style="padding:4px 8px">TVA (${f(d.vat)} %)</td><td style="padding:4px 8px;text-align:right">${eur(t.vat)}</td></tr><tr style="background:#1e3a5f;color:#fff"><td style="padding:6px 8px"><b>Total TTC</b></td><td style="padding:6px 8px;text-align:right"><b>${eur(t.ttc)}</b></td></tr></table>`;
}

/** Devis détaillé, à en-tête de l'entreprise. */
export function quoteDocument(d: PriceDoc, p: PriceParty, signature: string | null): string {
  const c = p.company;
  return `${head(`Devis - ${c.name}`)}
<div style="padding:18px 4px">
<table style="width:100%"><tr><td style="vertical-align:top"><b style="font-size:13pt;color:#1e3a5f">${f(c.name)}</b><br>${f(c.legal_form)}${c.legal_form ? "<br>" : ""}${esc(address(c))}<br>SIRET ${f(c.siret)}${c.phone ? `<br>${f(c.phone)}` : ""}${c.email ? `<br>${f(c.email)}` : ""}</td>
<td style="vertical-align:top;text-align:right"><div class="box" style="display:inline-block;text-align:left"><b>Destinataire</b><br>${f(p.tender.buyer) || "Acheteur"}</div></td></tr></table>
<h1 style="font-size:20pt;color:#1e3a5f;margin:22px 0 4px">Devis</h1>
<p style="margin:0">Objet : <b>${f(p.tender.title)}</b>${p.tender.reference ? `<br>Référence de la consultation : ${f(p.tender.reference)}` : ""}<br>Date : ${f(d.date)}</p>
<div class="sec">Détail des prix</div>
${linesTable(d)}
<div class="sec">Conditions</div>
<p>Offre valable ${f(d.validity)} jours à compter de la date limite de remise des offres.${d.delay.trim() ? `<br>Délai d'exécution proposé : ${f(d.delay)}.` : ""}<br>Prix établis conformément aux pièces de la consultation.</p>
<table style="width:100%;margin-top:18px"><tr><td>Fait à ${f(d.place)}, le ${f(d.date)}</td><td style="text-align:right;vertical-align:top"><b>Bon pour accord</b><br>${f(c.signatory_name)}${c.signatory_role ? `, ${f(c.signatory_role)}` : ""}<br>${sig(signature)}</td></tr></table>
</div></body></html>`;
}

/** Acte d'engagement reprenant les rubriques du formulaire ATTRI1 (A à E). La rubrique de l'acheteur reste vierge. */
export function engagementDocument(d: PriceDoc, p: PriceParty, signature: string | null): string {
  const c = p.company;
  const t = priceTotals(d);
  return `${head(`Acte d'engagement - ${c.name}`)}
<div style="padding:18px 4px">
<h1 style="text-align:center;font-size:20pt;color:#1e3a5f;margin:6px 0 2px">Acte d'engagement</h1>
<p style="text-align:center;margin:0 0 14px;color:#475569">Marchés publics</p>
<div class="sec">A - Objet de l'acte d'engagement</div>
<p>Objet du marché : <b>${f(p.tender.title)}</b>${p.tender.reference ? `<br>Référence de la consultation : ${f(p.tender.reference)}` : ""}<br>Cet acte d'engagement correspond à l'ensemble du marché, ou au lot indiqué ci-dessus.</p>
<div class="sec">B - Engagement du titulaire</div>
<p>Après avoir pris connaissance des pièces constitutives du marché, le signataire engage la société désignée ci-dessous à exécuter les prestations demandées dans les conditions définies par ces pièces, aux prix indiqués ci-dessous.</p>
<div class="box"><b>${f(c.name)}</b>${c.legal_form ? `, ${f(c.legal_form)}` : ""}<br>${esc(address(c))}<br>SIRET : ${f(c.siret)}${c.email ? `<br>Courriel : ${f(c.email)}` : ""}${c.phone ? ` · Téléphone : ${f(c.phone)}` : ""}</div>
<p style="margin-top:10px"><b>Prix</b></p>
<table class="t"><tbody><tr><td>Montant hors taxes</td><td class="n"><b>${eur(t.ht)}</b></td></tr><tr><td>TVA (${f(d.vat)} %)</td><td class="n">${eur(t.vat)}</td></tr><tr><td><b>Montant TTC</b></td><td class="n"><b>${eur(t.ttc)}</b></td></tr></tbody></table>
<p>Le détail des prix figure dans le devis ou le bordereau joint.${d.delay.trim() ? `<br>Délai d'exécution : ${f(d.delay)}.` : ""}</p>
<p><b>Compte à créditer</b><br>IBAN : ${f(d.iban)}${d.bic.trim() ? `<br>BIC : ${f(d.bic)}` : ""}<br>Titulaire du compte : ${f(c.name)}</p>
<div class="sec">C - Signature du titulaire</div>
<table style="width:100%"><tr><td style="vertical-align:top">Nom, prénom et qualité du signataire :<br><b>${f(c.signatory_name)}${c.signatory_role ? `, ${f(c.signatory_role)}` : ""}</b><br>Fait à ${f(d.place)}, le ${f(d.date)}</td><td style="text-align:right;vertical-align:top">Signature<br>${sig(signature)}</td></tr></table>
<div class="sec">D - Identification de l'acheteur</div>
<p>${f(p.tender.buyer) || "Acheteur"}</p>
<div class="sec">E - Décision de l'acheteur</div>
<p style="color:#64748b">Partie réservée à l'acheteur.</p>
<div style="height:90px;border:1px dashed #cbd5e1;border-radius:6px"></div>
</div></body></html>`;
}
