/**
 * DC1 (lettre de candidature, modèle 2019) et DC2 (déclaration du candidat, modèle 2023) de la Direction des
 * affaires juridiques du ministère de l'Économie, remplis avec les informations saisies par l'entreprise.
 * Les rubriques et leur ordre suivent les formulaires officiels. Aucune mention du site dans le document remis
 * à l'acheteur. `dcMissing` liste ce qui manque : le téléchargement est bloqué tant que la liste n'est pas vide.
 */
export type DcCompany = {
  name: string; siren: string | null; city: string | null; postal_code: string | null; email: string | null; phone: string | null; employees: string | null; references: string | null; certifications: string[];
  street?: string | null; siret?: string | null; legal_form?: string | null; revenue?: (string | null)[]; signatory_name?: string | null; signatory_role?: string | null;
  head_office?: string | null; is_sme?: string | null; registry?: string | null; fiscal_year_end?: string | null; last_fiscal_year?: string | null;
  insurance?: string | null; decennale?: string | null; proof_url?: string | null; is_legal_rep?: string | null;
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
const line = (label: string, value: string) => `<p style="margin:6px 0 2px">&#9658; ${esc(label)} :</p><p style="margin:0 0 6px 18px;min-height:14px;font-weight:bold">${value || "&nbsp;"}</p>`;
const note = (t: string) => `<p style="margin:2px 0 6px;font-size:8.5pt;font-style:italic;color:#475569">${esc(t)}</p>`;
const official = (code: string, title: string, sub: string) =>
  `<div style="font-size:8.5pt;line-height:1.2">MINISTÈRE DE L'ÉCONOMIE ET DES FINANCES<br>Direction des Affaires Juridiques</div>` + header(code, title, sub);
const updated = (d: string) => `<p style="margin-top:22px;font-size:8pt;color:#64748b">Date de la dernière mise à jour du formulaire : ${d}.</p>`;
const SIG_RE = /^data:image\/png;base64,[A-Za-z0-9+/=]+$/;
/** Signature : le formulaire officiel n'en prévoit pas au dépôt ; ajoutée seulement si la personne a signé (l'acheteur peut la demander). */
function signature(c: DcCompany, s?: DcSign): string {
  const mark =
    s?.signature && SIG_RE.test(s.signature) && s.signature.length < 400_000
      ? `<img src="${s.signature}" alt="Signature" width="200" height="72" style="width:200px;height:72px">`
      : filled(s?.initials)
        ? `<span style="font-family:'Brush Script MT','Segoe Script',cursive;font-size:20pt">${esc(s!.initials!.trim())}</span>`
        : "";
  if (!mark) return "";
  const who = esc([c.signatory_name?.trim(), c.signatory_role?.trim()].filter(Boolean).join(", "));
  return `<div style="margin-top:18px;page-break-inside:avoid">${table([
    row("Nom, prénom et qualité du signataire", who),
    row("Lieu et date", filled(s?.place) && filled(s?.date) ? `À ${esc(s!.place!.trim())}, le ${esc(s!.date!.trim())}` : ""),
    row("Signature", mark),
  ])}</div>`;
}
/** Exercices comptables (du … au …) à partir de la date de clôture et du dernier exercice. */
function exercises(c: DcCompany): string[] {
  const y = Number(c.last_fiscal_year);
  const end = (c.fiscal_year_end ?? "").trim();
  if (!y || !/^\d{2}\/\d{2}$/.test(end)) return ["", "", ""];
  const [dd, mm] = end.split("/").map(Number);
  return [0, 1, 2].map((k) => {
    const to = new Date(Date.UTC(y - k, mm - 1, dd));
    const from = new Date(to);
    from.setUTCFullYear(from.getUTCFullYear() - 1);
    from.setUTCDate(from.getUTCDate() + 1);
    const f = (d: Date) => d.toLocaleDateString("fr-FR", { timeZone: "UTC" });
    return `du ${f(from)} au ${f(to)}`;
  });
}

/** Ce qui manque pour un document complet (le téléchargement attend que tout soit rempli). */
export function dcMissing(c: DcCompany, t: DcTender, s: DcSign | undefined, form: "dc1" | "dc2"): string[] {
  const m: string[] = [];
  if (!filled(c.street) || !filled(c.postal_code) || !filled(c.city)) m.push("Adresse complète de l'entreprise");
  if (!/^\d{14}$/.test((c.siret ?? "").replace(/\s+/g, ""))) m.push("SIRET (14 chiffres)");
  if (!filled(c.email)) m.push("E-mail");
  if (!filled(c.phone)) m.push("Téléphone");
  if (form === "dc1" && t.lots.length && !(s?.lots?.length)) m.push("Le ou les lots pour lesquels vous candidatez");
  if (form === "dc2") {
    if (!filled(c.legal_form)) m.push("Forme juridique");
    if (!filled(c.is_sme)) m.push("Votre entreprise est-elle une PME (oui / non) ?");
    if (!filled(c.revenue?.[0])) m.push("Chiffre d'affaires du dernier exercice");
    if (!filled(c.last_fiscal_year) || !filled(c.fiscal_year_end)) m.push("Dernier exercice comptable et date de clôture");
    if (!filled(c.employees)) m.push("Nombre de salariés");
  }
  return m;
}

export function dc1Document(c: DcCompany, t: DcTender, s?: DcSign): string {
  const lots = t.lots.length ? (s?.lots ?? []) : [];
  return wrap("DC1 Lettre de candidature", [
    official("DC1", "LETTRE DE CANDIDATURE", "Désignation du mandataire par ses co-traitants"),
    note("Le formulaire DC1 est un modèle de lettre de candidature, qui peut être utilisé par les candidats aux marchés publics (marchés ou accords-cadres) pour présenter leur candidature. En cas d'allotissement, ce document peut être commun à plusieurs lots."),
    sec("A", "Identification de l'acheteur"),
    table([row("Acheteur", t_(t.buyer)), row("Référence de l'avis ou du dossier", t_(t.reference))]),
    sec("B", "Objet de la consultation"),
    table([row("Objet", esc(t.title)), row("Référence", t_(t.reference))]),
    sec("C", "Objet de la candidature"),
    p("La candidature est présentée :"),
    p(`${BOX(!t.lots.length)} pour le marché public (en cas de non allotissement) ;`),
    p(`${BOX(t.lots.length > 0 && lots.length === t.lots.length)} pour tous les lots de la procédure de passation du marché public ;`),
    p(`${BOX(t.lots.length > 0 && lots.length > 0 && lots.length < t.lots.length)} pour le ou les lots suivants de la procédure de passation du marché public :${lots.length && lots.length < t.lots.length ? `<br><b>${esc(lots.join(" ; "))}</b>` : ""}`),
    sec("D", "Présentation du candidat"),
    p(`${BOX(true)} Le candidat se présente seul :`),
    line("Nom commercial et dénomination sociale de l'unité ou de l'établissement qui exécutera la prestation", esc(c.name)),
    line("Adresses postale et du siège social (si elle est différente de l'adresse postale)", [address(c), filled(c.head_office) ? `Siège social : ${t_(c.head_office)}` : ""].filter(Boolean).join("<br>")),
    line("Adresse électronique", t_(c.email)),
    line("Numéros de téléphone et de télécopie", t_(c.phone)),
    line("Numéro SIRET", siret(c)),
    p(`${BOX(false)} Le candidat est un groupement d'entreprises :&nbsp;&nbsp; ${BOX(false)} conjoint &nbsp; OU &nbsp; ${BOX(false)} solidaire`),
    sec("E", "Identification des membres du groupement et répartition des prestations"),
    p("Sans objet : le candidat se présente seul."),
    sec("F", "Engagements du candidat individuel ou de chaque membre du groupement"),
    sub("F1 - Exclusions de la procédure"),
    p("Le candidat individuel, ou chaque membre du groupement, déclare sur l'honneur :"),
    p("a) dans l'hypothèse d'un marché public autre que de défense ou de sécurité, ne pas entrer dans l'un des cas d'exclusion prévus aux articles L. 2141-1 à L. 2141-5 ou aux articles L. 2141-7 à L. 2141-10 du code de la commande publique ;"),
    p("b) dans l'hypothèse d'un marché public de défense ou de sécurité, ne pas entrer dans l'un des cas d'exclusion prévus aux articles L. 2341-1 à L. 2341-3 ou aux articles L. 2141-7 à L. 2141-10 du code de la commande publique."),
    p(`Afin d'attester que le candidat individuel, ou chaque membre du groupement, n'est pas dans un de ces cas d'exclusion, cocher la case suivante : ${BOX(true)}`),
    sub("F2 - Documents de preuve disponibles en ligne"),
    p("Le cas échéant, adresse internet à laquelle les documents justificatifs et moyens de preuve sont accessibles directement et gratuitement, ainsi que l'ensemble des renseignements nécessaires pour y accéder :"),
    line("Adresse internet", t_(c.proof_url)),
    line("Renseignements nécessaires pour y accéder", filled(c.proof_url) ? `Numéro SIRET ${siret(c)}` : ""),
    sub("F3 - Capacités"),
    p("Le candidat individuel, ou les membres du groupement, produisent, aux fins de vérification de l'aptitude à exercer l'activité professionnelle, de la capacité économique et financière et des capacités techniques et professionnelles :"),
    p(`${BOX(true)} le formulaire DC2. &nbsp;&nbsp; ${BOX(false)} les documents établissant ses capacités, tels que demandés dans les documents de la consultation.`),
    sec("G", "Désignation du mandataire (en cas de groupement)"),
    p("Sans objet : le candidat se présente seul."),
    signature(c, s),
    updated("01/04/2019"),
  ].join(""));
}

export function dc2Document(c: DcCompany, t: DcTender, s?: DcSign): string {
  const ex = exercises(c);
  const rev = (i: number) => t_(c.revenue?.[i]);
  const caTable = `<table style="border-collapse:collapse;width:100%;margin:4px 0 12px;font-size:9.5pt"><tr><td style="padding:6px;border:1px solid #94A3B8;background:#F1F5F9"></td>${ex.map((e, i) => `<td style="padding:6px;border:1px solid #94A3B8;background:#F1F5F9;text-align:center">Exercice ${i + 1}<br>${e || "du … au …"}</td>`).join("")}</tr><tr><td style="padding:6px;border:1px solid #94A3B8">Chiffre d'affaires global hors taxes</td>${[0, 1, 2].map((i) => `<td style="padding:6px;border:1px solid #94A3B8;text-align:center;font-weight:bold">${rev(i) || "&nbsp;"}</td>`).join("")}</tr></table>`;
  const sme = (c.is_sme ?? "").toLowerCase();
  return wrap("DC2 Déclaration du candidat", [
    official("DC2", "DÉCLARATION DU CANDIDAT INDIVIDUEL", "ou du membre du groupement"),
    note("Le formulaire DC2 est un modèle de déclaration qui peut être utilisé par les candidats aux marchés publics (marchés ou accords-cadres) à l'appui de leur candidature (formulaire DC1)."),
    sec("A", "Identification de l'acheteur"),
    table([row("Acheteur", t_(t.buyer)), row("Référence de l'avis ou du dossier", t_(t.reference))]),
    sec("B", "Objet de la consultation"),
    table([row("Objet", esc(t.title)), row("Lot(s) concerné(s)", t.lots.length ? esc((s?.lots?.length ? s.lots : t.lots).join(" ; ")) : "Marché non alloti")]),
    sec("C", "Identification du candidat individuel ou du membre du groupement"),
    sub("C1 - Cas général"),
    line("Nom commercial et dénomination sociale de l'unité ou de l'établissement qui exécutera la prestation", esc(c.name)),
    line("Adresses postale et du siège social (si elle est différente de l'adresse postale)", [address(c), filled(c.head_office) ? `Siège social : ${t_(c.head_office)}` : ""].filter(Boolean).join("<br>")),
    line("Adresse électronique", t_(c.email)),
    line("Numéros de téléphone et de télécopie", t_(c.phone)),
    line("Numéro SIRET", siret(c)),
    line("Forme juridique du candidat individuel ou du membre du groupement", t_(c.legal_form)),
    p("Le candidat est-il une micro, une petite ou une moyenne entreprise (moins de 250 personnes et chiffre d'affaires annuel n'excédant pas 50 millions d'euros ou total du bilan annuel n'excédant pas 43 millions d'euros), au sens de la recommandation de la Commission du 6 mai 2003 (art. R. 2151-13 et R. 2351-12 du code de la commande publique) ?"),
    p(`${BOX(sme === "oui")} Oui &nbsp;&nbsp; ${BOX(sme === "non")} Non`),
    sub("C2 - Cas particuliers en cas de marché public réservé"),
    p("Sans objet : le candidat ne se prévaut d'aucun des statuts ouvrant droit à un marché réservé."),
    sub("C3 - Cas spécifiques relatifs aux conditions de participation"),
    p(`${BOX(false)} 1. Inscription sur une liste officielle d'opérateurs économiques agréés.`),
    p(`${BOX(false)} 2. Le candidat déclare sur l'honneur satisfaire à l'ensemble des conditions de participation requises par l'acheteur (seulement si l'acheteur l'a autorisé).`),
    sec("E", "Renseignements relatifs à l'aptitude à exercer l'activité professionnelle concernée par le contrat"),
    sub("E1 - Renseignements sur l'inscription sur un registre professionnel"),
    p(filled(c.registry) ? `<b>${t_(c.registry)}</b>` : `<b>Registre du commerce et des sociétés ou répertoire des métiers, numéro SIRET ${siret(c)}</b>`),
    sub("E3 - Documents de preuve disponibles en ligne"),
    line("Adresse internet", t_(c.proof_url)),
    sec("F", "Renseignements relatifs à la capacité économique et financière du candidat individuel ou du membre du groupement"),
    sub("F1 - Chiffres d'affaires hors taxes des trois derniers exercices disponibles"),
    caTable,
    sub("F2 - Autres informations requises par l'acheteur au titre de la capacité économique et financière"),
    p(filled(c.insurance) ? `Assurance des risques professionnels : <b>${t_(c.insurance)}</b>` : "Néant."),
    sub("F3 - Pour les marchés publics de travaux"),
    p(`${BOX((c.decennale ?? "").toLowerCase() === "oui")} En cochant cette case, le candidat déclare qu'il aura souscrit un contrat d'assurance le couvrant au regard de la responsabilité décennale (article L. 241-1 du code des assurances).`),
    sec("G", "Renseignements relatifs à la capacité technique et professionnelle du candidat individuel ou du membre du groupement"),
    sub("G1 - Renseignements demandés par l'acheteur au titre de la capacité technique et professionnelle"),
    table([
      row("Effectifs", t_(c.employees)),
      row("Certificats de qualification et certifications", c.certifications.length ? esc(c.certifications.join(", ")) : "Néant"),
      row("Références de prestations similaires", filled(c.references) ? esc(c.references!.trim()).replace(/\n/g, "<br>") : "Voir le mémoire technique joint."),
    ]),
    sec("H", "Capacités des opérateurs économiques sur lesquels le candidat individuel ou le membre du groupement s'appuie pour présenter sa candidature"),
    p("Sans objet : le candidat ne s'appuie pas sur les capacités d'autres opérateurs économiques."),
    sec("I", "Renseignements spécifiques aux marchés publics de défense ou de sécurité"),
    p("Sans objet."),
    signature(c, s),
    updated("21/11/2023"),
  ].join(""));
}
