/**
 * Déclarations simples souvent demandées (capacités) : effectif, matériel, chiffre d'affaires des 3 derniers exercices.
 * La personne remplit, on met en page. Document remis à l'acheteur : aucune mention du site. Fonctions pures.
 */
export type DeclKind = "staff" | "equipment" | "turnover";
export type DeclRow = { a: string; b: string; c: string };

export const DECL: Record<DeclKind, { title: string; sub: string; intro: string; cols: [string, string, string]; ph: [string, string, string]; min: number; rows: number; numeric?: boolean }> = {
  staff: {
    title: "Déclaration des effectifs",
    sub: "Effectifs moyens annuels du candidat",
    intro: "Le nombre moyen de personnes employées. Une ligne par année (les 3 dernières), et si vous le souhaitez, l'encadrement.",
    cols: ["Année", "Effectif total moyen", "Dont encadrement"],
    ph: ["2025", "ex. 6", "ex. 1"],
    min: 1,
    rows: 3,
  },
  equipment: {
    title: "Déclaration des moyens matériels",
    sub: "Outillage, matériel et équipement technique dont dispose le candidat",
    intro: "Vos véhicules, machines et outils utiles pour ce marché. Une ligne par type de matériel.",
    cols: ["Matériel / équipement", "Quantité", "Propriété ou location"],
    ph: ["ex. Camion benne 3,5 t", "ex. 2", "Propriété"],
    min: 2,
    rows: 4,
  },
  turnover: {
    title: "Déclaration du chiffre d'affaires",
    sub: "Chiffre d'affaires global et part concernée par le marché, sur les trois derniers exercices disponibles",
    intro: "Votre chiffre d'affaires hors taxe sur vos 3 derniers exercices (vous le trouvez sur votre bilan ou auprès de votre comptable). Entreprise récente : remplissez les exercices que vous avez.",
    cols: ["Exercice", "Chiffre d'affaires global HT", "Dont activité objet du marché HT"],
    ph: ["2025", "ex. 320 000 €", "ex. 120 000 €"],
    min: 1,
    rows: 3,
  },
};

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const f = (s: string | null | undefined) => (s ?? "").trim();

export function blankRows(k: DeclKind): DeclRow[] {
  const y = new Date().getFullYear();
  return Array.from({ length: DECL[k].rows }, (_, i) => ({ a: k === "equipment" ? "" : String(y - 1 - i), b: "", c: "" }));
}

export function readRows(k: DeclKind, raw: unknown): DeclRow[] {
  if (!Array.isArray(raw) || !raw.length) return blankRows(k);
  return raw.slice(0, 30).map((x) => {
    const o = (x && typeof x === "object" ? x : {}) as Partial<DeclRow>;
    return { a: String(o.a ?? ""), b: String(o.b ?? ""), c: String(o.c ?? "") };
  });
}

export function declMissing(k: DeclKind, rows: DeclRow[]): string[] {
  const full = rows.filter((r) => f(r.a) && f(r.b));
  const m: string[] = [];
  if (full.length < DECL[k].min) m.push(k === "equipment" ? "Au moins 2 matériels avec leur quantité" : `Au moins ${DECL[k].min} ligne complète (${DECL[k].cols[0].toLowerCase()} et ${DECL[k].cols[1].toLowerCase()})`);
  const partial = rows.filter((r) => (f(r.b) || f(r.c)) && !f(r.a));
  if (partial.length) m.push(`${partial.length} ligne${partial.length > 1 ? "s" : ""} sans ${DECL[k].cols[0].toLowerCase()}`);
  return m;
}

export function declDocument(k: DeclKind, rows: DeclRow[], c: { name: string; siret: string | null; city: string | null }, t: { title: string; buyer: string | null; reference: string | null }, sign?: { name?: string | null; role?: string | null; place?: string | null; date?: string | null; signature?: string | null }): string {
  const d = DECL[k];
  const kept = rows.filter((r) => f(r.a) && f(r.b));
  const th = (x: string) => `<th style="background:#1e3a5f;color:#fff;text-align:left;padding:6px 8px">${esc(x)}</th>`;
  const td = (x: string) => `<td style="border-bottom:1px solid #cbd5e1;padding:6px 8px;vertical-align:top">${x}</td>`;
  return `<html><head><meta charset="utf-8"><title>${esc(d.title)}</title><style>*{-webkit-print-color-adjust:exact;print-color-adjust:exact}</style></head><body style="font-family:Arial,sans-serif;font-size:10pt;color:#111;line-height:1.4;margin:0">
<div style="height:8px;background:#1e3a5f;margin:0 0 14px"></div>
<table style="border-collapse:collapse;width:100%;margin-bottom:12px"><tr><td style="padding:10px;border:2px solid #1e3a5f"><div style="font-size:9pt;letter-spacing:1px">MARCHÉS PUBLICS · CAPACITÉS DU CANDIDAT</div><div style="font-size:15pt;font-weight:bold;margin-top:2px">${esc(d.title.toUpperCase())}</div><div style="font-size:9pt">${esc(d.sub)}</div><div style="width:48px;height:4px;background:#0f766e;margin-top:6px;border-radius:2px"></div></td></tr></table>
<table style="border-collapse:collapse;width:100%;margin-bottom:12px">
<tr><td style="width:30%;padding:5px 8px;background:#eef2f7;font-weight:bold">Candidat</td><td style="padding:5px 8px">${esc(c.name)}${c.city ? `, ${esc(c.city)}` : ""}${c.siret ? ` · SIRET ${esc(c.siret)}` : ""}</td></tr>
<tr><td style="padding:5px 8px;background:#eef2f7;font-weight:bold">Acheteur</td><td style="padding:5px 8px">${esc(t.buyer ?? "")}</td></tr>
<tr><td style="padding:5px 8px;background:#eef2f7;font-weight:bold">Consultation</td><td style="padding:5px 8px">${esc(t.title)}${t.reference ? ` (réf. ${esc(t.reference)})` : ""}</td></tr></table>
<table style="border-collapse:collapse;width:100%;font-size:9.5pt"><thead><tr>${d.cols.map(th).join("")}</tr></thead><tbody>
${kept.map((r) => `<tr>${td(`<b>${esc(f(r.a))}</b>`)}${td(esc(f(r.b)))}${td(esc(f(r.c)))}</tr>`).join("")}
</tbody></table>
<p style="margin-top:14px">Le candidat certifie sur l'honneur l'exactitude des informations ci-dessus.</p>
${f(sign?.name) ? `<p style="margin-top:18px">${esc(f(sign?.name))}${f(sign?.role) ? `, ${esc(f(sign?.role))}` : ""}${f(sign?.place) && f(sign?.date) ? `<br>À ${esc(f(sign?.place))}, le ${esc(f(sign?.date))}` : ""}</p>` : ""}
${sign?.signature && /^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(sign.signature) && sign.signature.length < 400_000 ? `<img src="${sign.signature}" alt="Signature" width="200" height="72" style="width:200px;height:72px">` : ""}
</body></html>`;
}
