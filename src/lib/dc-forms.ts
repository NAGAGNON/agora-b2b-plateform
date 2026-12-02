/**
 * DC1 (lettre de candidature) et DC2 (déclaration du candidat) pré-remplis avec la fiche entreprise et
 * l'appel d'offres. Ce qui n'est pas connu reste « [À compléter] » : rien n'est inventé. Document Word.
 */
export type DcCompany = { name: string; siren: string | null; city: string | null; postal_code: string | null; email: string | null; phone: string | null; employees: string | null; references: string | null; certifications: string[] };
export type DcTender = { title: string; buyer: string | null; reference: string | null; lots: string[]; deadline: string | null };

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const TODO = (what: string) => `<span style="background:#FFF7D6;color:#7A5B00">[À compléter : ${esc(what)}]</span>`;
const v = (x: string | null | undefined, what: string) => (x && x.trim() ? esc(x.trim()) : TODO(what));
const row = (k: string, val: string) => `<tr><td style="width:38%;padding:6px;border:1px solid #CBD5E1;color:#475569">${esc(k)}</td><td style="padding:6px;border:1px solid #CBD5E1">${val}</td></tr>`;
const table = (rows: string[]) => `<table style="border-collapse:collapse;width:100%;margin:6px 0 14px">${rows.join("")}</table>`;
const h = (t: string) => `<h2 style="font-size:13pt;color:#0F2D4A;margin:16px 0 6px">${esc(t)}</h2>`;
const wrap = (title: string, body: string) =>
  `<html><head><meta charset="utf-8"><title>${esc(title)}</title></head><body style="font-family:Arial,sans-serif;font-size:10.5pt;line-height:1.4">
<h1 style="font-size:16pt;color:#0F2D4A">${esc(title)}</h1>
<p style="color:#64748B">Pré-rempli par LinkProB2B avec votre fiche entreprise. Vérifiez chaque information, complétez les passages surlignés, puis signez. Si l'acheteur impose son propre formulaire (ou le DUME), recopiez-y ces informations.</p>
${body}</body></html>`;

export function dc1Document(c: DcCompany, t: DcTender): string {
  const siret = c.siren ? `${esc(c.siren)} ${TODO("les 5 derniers chiffres du SIRET")}` : TODO("numéro SIRET");
  return wrap("DC1 — Lettre de candidature", [
    h("A — Identification de l'acheteur"),
    table([row("Acheteur", v(t.buyer, "nom de l'acheteur"))]),
    h("B — Objet de la consultation"),
    table([row("Objet", esc(t.title)), row("Référence", v(t.reference, "référence de la consultation"))]),
    h("C — Objet de la candidature"),
    `<p>${t.lots.length ? `La candidature est présentée pour : ${TODO("le ou les lots choisis parmi : " + t.lots.join(" ; "))}` : "La candidature est présentée pour le marché entier."}</p>`,
    h("D — Présentation du candidat"),
    "<p>☒ Le candidat se présente seul.&nbsp;&nbsp; ☐ Le candidat est un groupement d'entreprises (à cocher si besoin).</p>",
    h("E — Identification du candidat"),
    table([
      row("Nom commercial et dénomination sociale", esc(c.name)),
      row("Adresse de l'établissement", `${TODO("numéro et rue")} ${v(c.postal_code, "code postal")} ${v(c.city, "ville")}`),
      row("Adresse électronique", v(c.email, "e-mail")),
      row("Téléphone", v(c.phone, "téléphone")),
      row("Numéro SIRET", siret),
    ]),
    h("F — Engagements du candidat"),
    "<p>Le candidat déclare sur l'honneur ne pas entrer dans l'un des cas d'exclusion prévus aux articles L. 2141-1 à L. 2141-5 et L. 2141-7 à L. 2141-10 du Code de la commande publique, et être en règle au regard des articles L. 5212-1 à L. 5212-11 du Code du travail (emploi des travailleurs handicapés).</p>",
    h("H — Signature"),
    table([row("Nom, prénom et qualité du signataire", TODO("nom, prénom et fonction")), row("Lieu et date", TODO("lieu et date")), row("Signature", TODO("signature"))]),
  ].join(""));
}

export function dc2Document(c: DcCompany, t: DcTender): string {
  return wrap("DC2 — Déclaration du candidat", [
    h("A — Identification de l'acheteur"),
    table([row("Acheteur", v(t.buyer, "nom de l'acheteur"))]),
    h("B — Objet de la consultation"),
    table([row("Objet", esc(t.title)), row("Référence", v(t.reference, "référence de la consultation"))]),
    h("C — Identification du candidat"),
    table([
      row("Dénomination", esc(c.name)),
      row("Adresse", `${TODO("numéro et rue")} ${v(c.postal_code, "code postal")} ${v(c.city, "ville")}`),
      row("SIREN / SIRET", c.siren ? `${esc(c.siren)} ${TODO("compléter le SIRET")}` : TODO("SIRET")),
      row("Forme juridique", TODO("SARL, SAS, EI…")),
      row("Adresse électronique", v(c.email, "e-mail")),
      row("Téléphone", v(c.phone, "téléphone")),
    ]),
    h("D — Situation juridique"),
    "<p>Le candidat n'est pas en redressement judiciaire. " + TODO("si vous l'êtes, joindre le jugement") + "</p>",
    h("E — Capacité économique et financière"),
    table([row("Chiffre d'affaires global — dernier exercice", TODO("montant HT")), row("Exercice précédent", TODO("montant HT")), row("Exercice d'avant", TODO("montant HT"))]),
    h("F — Capacités techniques et professionnelles"),
    table([
      row("Effectifs", v(c.employees, "nombre de salariés")),
      row("Certifications et qualifications", c.certifications.length ? esc(c.certifications.join(", ")) : TODO("certifications, qualifications")),
      row("Références de travaux ou prestations similaires", c.references?.trim() ? esc(c.references.trim()).replace(/\n/g, "<br>") : TODO("2 ou 3 références : client, année, montant")),
    ]),
    h("G — Signature"),
    table([row("Nom, prénom et qualité du signataire", TODO("nom, prénom et fonction")), row("Lieu et date", TODO("lieu et date"))]),
  ].join(""));
}
