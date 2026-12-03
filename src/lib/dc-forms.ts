/**
 * DC1 (lettre de candidature, modèle 2019) et DC2 (déclaration du candidat, modèle 2023) de la Direction des
 * affaires juridiques du ministère de l'Économie, remplis avec les informations saisies par l'entreprise.
 * Les rubriques et leur ordre suivent les formulaires officiels. Aucune mention du site dans le document remis
 * à l'acheteur. `dcMissing` liste ce qui manque : le téléchargement est bloqué tant que la liste n'est pas vide.
 */
export type DcCompany = {
  name: string; siren: string | null; city: string | null; postal_code: string | null; email: string | null; phone: string | null; employees: string | null; references: string | null; certifications: string[];
  street?: string | null; siret?: string | null; legal_form?: string | null; revenue?: (string | null)[]; signatory_name?: string | null; signatory_role?: string | null;
};
/** Propre à ce dépôt : lots choisis, lieu, date et signature (image dessinée ou initiales). */
export type DcSign = { lots?: string[]; place?: string | null; date?: string | null; signature?: string | null; initials?: string | null };
export type DcTender = { title: string; buyer: string | null; reference: string | null; lots: string[]; deadline: string | null };

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const filled = (x?: string | null) => Boolean(x && x.trim());
const t_ = (x?: string | null) => (filled(x) ? esc(x!.trim()) : "");
const BOX = (on: boolean) => (on ? "&#9746;" : "&#9744;");
const row = (k: string, val: string) =>
  `<tr><td style="width:36%;padding:6px 8px;border:1px solid #94A3B8;background:#F1F5F9;vertical-align:top">${esc(k)}</td><td style="padding:6px 8px;border:1px solid #94A3B8;vertical-align:top">${val}</td></tr>`;
const table = (rows: string[]) => `<table style="border-collapse:collapse;width:100%;margin:4px 0 12px">${rows.join("")}</table>`;
const sec = (letter: string, title: string) =>
  `<h2 style="font-size:11pt;margin:18px 0 6px;padding:5px 8px;background:#E2E8F0;color:#1E3A5F;border-left:5px solid #1E3A5F">${esc(letter)} - ${esc(title)}</h2>`;
const sub = (t: string) => `<p style="margin:8px 0 4px;font-weight:bold">${esc(t)}</p>`;
const p = (t: string) => `<p style="margin:4px 0">${t}</p>`;
const header = (code: string, title: string, subtitle: string) =>
  `<table style="border-collapse:collapse;width:100%;margin-bottom:10px"><tr>
<td style="padding:8px;border:2px solid #1E3A5F"><div style="font-size:9pt;letter-spacing:1px">MARCHÉS PUBLICS ET ACCORDS-CADRES</div><div style="font-size:15pt;font-weight:bold;margin-top:2px">${esc(title)}</div><div style="font-size:9pt;margin-top:2px">${esc(subtitle)}</div></td>
<td style="width:90px;padding:8px;border:2px solid #1E3A5F;text-align:center;font-size:20pt;font-weight:bold;color:#1E3A5F">${esc(code)}</td></tr></table>`;
const wrap = (title: string, html: string) =>
  `<html><head><meta charset="utf-8"><title>${esc(title)}</title><style>*{-webkit-print-color-adjust:exact;print-color-adjust:exact}</style></head><body style="font-family:Arial,sans-serif;font-size:10pt;line-height:1.35;color:#111">${html}</body></html>`;

const address = (c: DcCompany) => [t_(c.street), [t_(c.postal_code), t_(c.city)].filter(Boolean).join(" ")].filter(Boolean).join(", ");
const siret = (c: DcCompany) => (filled(c.siret) ? esc(c.siret!.replace(/\s+/g, "")) : "");
const SIG_RE = /^data:image\/png;base64,[A-Za-z0-9+/=]+$/;
function signature(c: DcCompany, s?: DcSign): string {
  const who = esc([c.signatory_name?.trim(), c.signatory_role?.trim()].filter(Boolean).join(", "));
  const mark =
    s?.signature && SIG_RE.test(s.signature) && s.signature.length < 400_000
      ? `<img src="${s.signature}" alt="Signature" width="200" height="72" style="width:200px;height:72px">`
      : filled(s?.initials)
        ? `<span style="font-family:'Brush Script MT','Segoe Script',cursive;font-size:20pt">${esc(s!.initials!.trim())}</span>`
        : "";
  return table([
    row("Nom, prénom et qualité du signataire", who),
    row("Lieu et date de signature", filled(s?.place) && filled(s?.date) ? `À ${esc(s!.place!.trim())}, le ${esc(s!.date!.trim())}` : ""),
    row("Signature", mark || "&nbsp;<br>&nbsp;"),
  ]);
}

/** Ce qui manque pour un document complet (le téléchargement attend que tout soit rempli). */
export function dcMissing(c: DcCompany, t: DcTender, s: DcSign | undefined, form: "dc1" | "dc2"): string[] {
  const m: string[] = [];
  if (!filled(c.street) || !filled(c.postal_code) || !filled(c.city)) m.push("Adresse complète de l'entreprise");
  if (!/^\d{14}$/.test((c.siret ?? "").replace(/\s+/g, ""))) m.push("SIRET (14 chiffres)");
  if (!filled(c.email)) m.push("E-mail");
  if (!filled(c.phone)) m.push("Téléphone");
  if (!filled(c.legal_form)) m.push("Forme juridique");
  if (!filled(c.signatory_name) || !filled(c.signatory_role)) m.push("Nom et fonction de la personne qui signe");
  if (form === "dc1" && t.lots.length && !(s?.lots?.length)) m.push("Le ou les lots pour lesquels vous candidatez");
  if (form === "dc2") {
    if (!filled(c.employees)) m.push("Nombre de salariés");
    if (!filled(c.revenue?.[0])) m.push("Chiffre d'affaires de la dernière année");
  }
  return m;
}

export function dc1Document(c: DcCompany, t: DcTender, s?: DcSign): string {
  const lots = t.lots.length ? (s?.lots ?? []) : [];
  return wrap("DC1 Lettre de candidature", [
    header("DC1", "LETTRE DE CANDIDATURE", "Habilitation du mandataire par ses co-traitants"),
    sec("A", "Identification de l'acheteur"),
    table([row("Désignation de l'acheteur", t_(t.buyer))]),
    sec("B", "Objet de la consultation"),
    table([row("Objet de la consultation", esc(t.title)), row("Référence de la consultation", t_(t.reference))]),
    sec("C", "Objet de la candidature"),
    p("La candidature est présentée :"),
    p(`${BOX(!t.lots.length)} pour le marché public (ou pour l'accord-cadre)`),
    p(`${BOX(t.lots.length > 0 && lots.length === t.lots.length)} pour tous les lots de la procédure de passation du marché public`),
    p(`${BOX(t.lots.length > 0 && lots.length > 0 && lots.length < t.lots.length)} pour le lot n° ou les lots suivants :${lots.length && lots.length < t.lots.length ? " " + esc(lots.join(" ; ")) : ""}`),
    sec("D", "Présentation du candidat"),
    p(`${BOX(true)} Le candidat se présente seul.`),
    p(`${BOX(false)} Le candidat est un groupement d'entreprises.`),
    sec("E", "Identification du candidat"),
    table([
      row("Nom commercial et dénomination sociale", esc(c.name)),
      row("Adresse de l'établissement", address(c)),
      row("Adresse électronique", t_(c.email)),
      row("Numéros de téléphone", t_(c.phone)),
      row("Numéro SIRET", siret(c)),
      row("Forme juridique", t_(c.legal_form)),
    ]),
    sec("F", "Engagements du candidat"),
    sub("F1 - Attestations sur l'honneur"),
    p("Le candidat déclare sur l'honneur :"),
    p("a) n'entrer dans aucun des cas d'exclusion de la procédure de passation des marchés publics prévus aux articles L. 2141-1 à L. 2141-5 ou aux articles L. 2141-7 à L. 2141-10 du code de la commande publique ;"),
    p("b) être en règle au regard des articles L. 5212-1 à L. 5212-11 du code du travail concernant l'emploi des travailleurs handicapés."),
    sub("F2 - Documents de preuve disponibles en ligne"),
    p("Les documents justificatifs peuvent être obtenus gratuitement par l'acheteur auprès des administrations concernées (attestations fiscales et sociales, extrait Kbis) à partir du numéro SIRET indiqué ci-dessus."),
    sub("F3 - Capacités"),
    p("Le candidat déclare disposer des capacités économiques et financières, techniques et professionnelles nécessaires à l'exécution du marché public, détaillées dans le formulaire DC2 joint ou dans les documents demandés par l'acheteur."),
    sec("G", "Désignation du mandataire (en cas de groupement d'entreprises)"),
    p("Sans objet : le candidat se présente seul."),
    `<h2 style="font-size:11pt;margin:18px 0 6px;padding:5px 8px;background:#E2E8F0;color:#1E3A5F;border-left:5px solid #1E3A5F">Signature</h2>`,
    signature(c, s),
  ].join(""));
}

export function dc2Document(c: DcCompany, t: DcTender, s?: DcSign): string {
  const rev = (i: number) => t_(c.revenue?.[i]);
  return wrap("DC2 Déclaration du candidat", [
    header("DC2", "DÉCLARATION DU CANDIDAT", "Candidat individuel ou membre du groupement"),
    sec("A", "Identification de l'acheteur"),
    table([row("Désignation de l'acheteur", t_(t.buyer))]),
    sec("B", "Objet de la consultation"),
    table([row("Objet de la consultation", esc(t.title)), row("Référence de la consultation", t_(t.reference))]),
    sec("C", "Identification du candidat individuel ou du membre du groupement"),
    sub("C1 - Cas général"),
    table([
      row("Nom commercial et dénomination sociale", esc(c.name)),
      row("Adresse de l'établissement qui exécutera la prestation", address(c)),
      row("Adresse électronique", t_(c.email)),
      row("Numéros de téléphone", t_(c.phone)),
      row("Numéro SIRET", siret(c)),
      row("Forme juridique", t_(c.legal_form)),
    ]),
    sub("Situation juridique"),
    p(`${BOX(false)} Le candidat est en redressement judiciaire (il joint alors la copie du ou des jugements prononcés).`),
    p(`${BOX(true)} Le candidat n'est pas en redressement judiciaire.`),
    sec("E", "Aptitude à exercer l'activité professionnelle"),
    p(filled(c.certifications.join("")) ? `Inscriptions, qualifications et certifications : ${esc(c.certifications.join(", "))}.` : "Inscription au registre du commerce et des sociétés ou au répertoire des métiers, vérifiable à partir du numéro SIRET."),
    sec("F", "Capacité économique et financière"),
    table([
      row("Chiffre d'affaires global hors taxes, dernier exercice disponible", rev(0)),
      row("Chiffre d'affaires global hors taxes, exercice précédent", rev(1)),
      row("Chiffre d'affaires global hors taxes, exercice antérieur", rev(2)),
    ]),
    sec("G", "Capacités techniques et professionnelles"),
    table([
      row("Effectifs", t_(c.employees)),
      row("Certificats de qualification et certifications", c.certifications.length ? esc(c.certifications.join(", ")) : "Néant"),
      row("Références de prestations similaires", filled(c.references) ? esc(c.references!.trim()).replace(/\n/g, "<br>") : "Voir le mémoire technique joint."),
    ]),
    sec("H", "Capacités des opérateurs économiques sur lesquels le candidat s'appuie"),
    p("Sans objet : le candidat ne fait pas appel aux capacités d'autres opérateurs économiques."),
    `<h2 style="font-size:11pt;margin:18px 0 6px;padding:5px 8px;background:#E2E8F0;color:#1E3A5F;border-left:5px solid #1E3A5F">Signature</h2>`,
    signature(c, s),
  ].join(""));
}
