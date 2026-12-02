/**
 * DC1 (lettre de candidature) et DC2 (déclaration du candidat) pré-remplis avec la fiche entreprise et
 * l'appel d'offres. Ce qui n'est pas connu reste « [À compléter] » : rien n'est inventé. Document Word.
 */
export type DcCompany = {
  name: string; siren: string | null; city: string | null; postal_code: string | null; email: string | null; phone: string | null; employees: string | null; references: string | null; certifications: string[];
  /** Saisis sur le site (facultatif) */
  street?: string | null; siret?: string | null; legal_form?: string | null; revenue?: (string | null)[]; signatory_name?: string | null; signatory_role?: string | null;
};
/** Ce qui est propre à ce dépôt : lots choisis, lieu, date et signature (image dessinée ou initiales). */
export type DcSign = { lots?: string[]; place?: string | null; date?: string | null; signature?: string | null; initials?: string | null };
export type DcTender = { title: string; buyer: string | null; reference: string | null; lots: string[]; deadline: string | null };

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const TODO = (what: string) => `<span style="background:#E0F2FE;color:#075985">[À compléter : ${esc(what)}]</span>`;
const v = (x: string | null | undefined, what: string) => (x && x.trim() ? esc(x.trim()) : TODO(what));
const row = (k: string, val: string) => `<tr><td style="width:38%;padding:6px;border:1px solid #CBD5E1;color:#475569">${esc(k)}</td><td style="padding:6px;border:1px solid #CBD5E1">${val}</td></tr>`;
const table = (rows: string[]) => `<table style="border-collapse:collapse;width:100%;margin:6px 0 14px">${rows.join("")}</table>`;
const h = (t: string) => `<h2 style="font-size:13pt;color:#0F2D4A;margin:16px 0 6px">${esc(t)}</h2>`;
const wrap = (title: string, body: string) =>
  `<html><head><meta charset="utf-8"><title>${esc(title)}</title></head><body style="font-family:Arial,sans-serif;font-size:10.5pt;line-height:1.4">
<h1 style="font-size:16pt;color:#0F2D4A">${esc(title)}</h1>
<p style="color:#64748B">Rempli sur LinkProB2B avec les informations de votre entreprise. Vérifiez chaque information avant l'envoi. Si l'acheteur impose son propre formulaire (ou le DUME), recopiez-y ces informations.</p>
${body}</body></html>`;

const filled = (x?: string | null) => Boolean(x && x.trim());
const siretOf = (c: DcCompany) => (filled(c.siret) ? esc(c.siret!.trim()) : c.siren ? `${esc(c.siren)} ${TODO("les 5 derniers chiffres du SIRET")}` : TODO("numéro SIRET"));
const addressOf = (c: DcCompany) => `${filled(c.street) ? esc(c.street!.trim()) : TODO("numéro et rue")} ${v(c.postal_code, "code postal")} ${v(c.city, "ville")}`;
const signatoryOf = (c: DcCompany) =>
  filled(c.signatory_name) ? esc([c.signatory_name!.trim(), c.signatory_role?.trim()].filter(Boolean).join(", ")) : TODO("nom, prénom et fonction");
const placeDateOf = (s?: DcSign) => (filled(s?.place) && filled(s?.date) ? `À ${esc(s!.place!.trim())}, le ${esc(s!.date!.trim())}` : TODO("lieu et date"));
const SIG_RE = /^data:image\/png;base64,[A-Za-z0-9+/=]+$/;
const signatureOf = (s?: DcSign) =>
  s?.signature && SIG_RE.test(s.signature) && s.signature.length < 400_000
    ? `<img src="${s.signature}" alt="Signature" width="220" height="80" style="width:220px;height:80px">`
    : filled(s?.initials)
      ? `<span style="font-family:'Brush Script MT','Segoe Script',cursive;font-size:22pt;color:#0F2D4A">${esc(s!.initials!.trim())}</span>`
      : TODO("signature");

export function dc1Document(c: DcCompany, t: DcTender, sign?: DcSign): string {
  const siret = siretOf(c);
  return wrap("DC1 — Lettre de candidature", [
    h("A — Identification de l'acheteur"),
    table([row("Acheteur", v(t.buyer, "nom de l'acheteur"))]),
    h("B — Objet de la consultation"),
    table([row("Objet", esc(t.title)), row("Référence", v(t.reference, "référence de la consultation"))]),
    h("C — Objet de la candidature"),
    `<p>${t.lots.length ? (sign?.lots?.length ? `La candidature est présentée pour : ${esc(sign.lots.join(" ; "))}` : `La candidature est présentée pour : ${TODO("le ou les lots choisis parmi : " + t.lots.join(" ; "))}`) : "La candidature est présentée pour le marché entier."}</p>`,
    h("D — Présentation du candidat"),
    "<p>☒ Le candidat se présente seul.&nbsp;&nbsp; ☐ Le candidat est un groupement d'entreprises (à cocher si besoin).</p>",
    h("E — Identification du candidat"),
    table([
      row("Nom commercial et dénomination sociale", esc(c.name)),
      row("Adresse de l'établissement", addressOf(c)),
      row("Adresse électronique", v(c.email, "e-mail")),
      row("Téléphone", v(c.phone, "téléphone")),
      row("Numéro SIRET", siret),
    ]),
    h("F — Engagements du candidat"),
    "<p>Le candidat déclare sur l'honneur ne pas entrer dans l'un des cas d'exclusion prévus aux articles L. 2141-1 à L. 2141-5 et L. 2141-7 à L. 2141-10 du Code de la commande publique, et être en règle au regard des articles L. 5212-1 à L. 5212-11 du Code du travail (emploi des travailleurs handicapés).</p>",
    h("H — Signature"),
    table([row("Nom, prénom et qualité du signataire", signatoryOf(c)), row("Lieu et date", placeDateOf(sign)), row("Signature", signatureOf(sign))]),
  ].join(""));
}

export function dc2Document(c: DcCompany, t: DcTender, sign?: DcSign): string {
  const rev = (i: number) => (filled(c.revenue?.[i]) ? esc(c.revenue![i]!.trim()) : TODO("montant HT"));
  return wrap("DC2 — Déclaration du candidat", [
    h("A — Identification de l'acheteur"),
    table([row("Acheteur", v(t.buyer, "nom de l'acheteur"))]),
    h("B — Objet de la consultation"),
    table([row("Objet", esc(t.title)), row("Référence", v(t.reference, "référence de la consultation"))]),
    h("C — Identification du candidat"),
    table([
      row("Dénomination", esc(c.name)),
      row("Adresse", addressOf(c)),
      row("SIREN / SIRET", siretOf(c)),
      row("Forme juridique", v(c.legal_form, "SARL, SAS, EI…")),
      row("Adresse électronique", v(c.email, "e-mail")),
      row("Téléphone", v(c.phone, "téléphone")),
    ]),
    h("D — Situation juridique"),
    "<p>Le candidat n'est pas en redressement judiciaire. (S'il l'est, il joint la copie du jugement.)</p>",
    h("E — Capacité économique et financière"),
    table([row("Chiffre d'affaires global — dernier exercice", rev(0)), row("Exercice précédent", rev(1)), row("Exercice d'avant", rev(2))]),
    h("F — Capacités techniques et professionnelles"),
    table([
      row("Effectifs", v(c.employees, "nombre de salariés")),
      row("Certifications et qualifications", c.certifications.length ? esc(c.certifications.join(", ")) : TODO("certifications, qualifications")),
      row("Références de travaux ou prestations similaires", c.references?.trim() ? esc(c.references.trim()).replace(/\n/g, "<br>") : TODO("2 ou 3 références : client, année, montant")),
    ]),
    h("G — Signature"),
    table([row("Nom, prénom et qualité du signataire", signatoryOf(c)), row("Lieu et date", placeDateOf(sign)), row("Signature", signatureOf(sign))]),
  ].join(""));
}
