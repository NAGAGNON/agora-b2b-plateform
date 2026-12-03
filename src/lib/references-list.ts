/**
 * Liste des principales prestations des trois dernières années (montant, date, destinataire public ou privé),
 * pièce couramment demandée au titre des capacités techniques. La déclaration du candidat suffit à défaut
 * d'attestations des clients. Document remis à l'acheteur : aucune mention du site. Fonctions pures (testées).
 */
export type RefLine = { year: string; client: string; kind: "public" | "privé" | ""; service: string; amount: string };

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const f = (s: string | null | undefined) => (s ?? "").trim();

export function readRefs(raw: unknown): RefLine[] {
  const blank: RefLine = { year: "", client: "", kind: "", service: "", amount: "" };
  if (!Array.isArray(raw) || !raw.length) return [blank, { ...blank }, { ...blank }];
  return raw.slice(0, 30).map((x) => ({ ...blank, ...(x && typeof x === "object" ? (x as Partial<RefLine>) : {}) }));
}

export function refsMissing(lines: RefLine[]): string[] {
  const full = lines.filter((l) => f(l.year) && f(l.client) && f(l.service) && f(l.amount) && l.kind);
  const partial = lines.filter((l) => (f(l.year) || f(l.client) || f(l.service) || f(l.amount)) && !full.includes(l));
  const m: string[] = [];
  if (full.length < 2) m.push("Au moins 2 prestations complètes (année, client, public ou privé, prestation, montant)");
  if (partial.length) m.push(`${partial.length} ligne${partial.length > 1 ? "s" : ""} incomplète${partial.length > 1 ? "s" : ""}`);
  return m;
}

export function refsDocument(lines: RefLine[], c: { name: string; siret: string | null; city: string | null }, t: { title: string; buyer: string | null; reference: string | null }, sign?: { name?: string | null; role?: string | null; place?: string | null; date?: string | null; signature?: string | null }): string {
  const rows = lines.filter((l) => f(l.client) && f(l.service));
  const th = (x: string) => `<th style="background:#1e3a5f;color:#fff;text-align:left;padding:6px 8px">${x}</th>`;
  const td = (x: string) => `<td style="border-bottom:1px solid #cbd5e1;padding:6px 8px;vertical-align:top">${x}</td>`;
  return `<html><head><meta charset="utf-8"><title>Liste des principales prestations</title><style>*{-webkit-print-color-adjust:exact;print-color-adjust:exact}</style></head><body style="font-family:Arial,sans-serif;font-size:10pt;color:#111;line-height:1.4;margin:0">
<div style="height:8px;background:#1e3a5f;margin:0 0 14px"></div>
<table style="border-collapse:collapse;width:100%;margin-bottom:12px"><tr><td style="padding:10px;border:2px solid #1e3a5f"><div style="font-size:9pt;letter-spacing:1px">MARCHÉS PUBLICS · CAPACITÉS TECHNIQUES ET PROFESSIONNELLES</div><div style="font-size:15pt;font-weight:bold;margin-top:2px">LISTE DES PRINCIPALES PRESTATIONS</div><div style="font-size:9pt">réalisées au cours des trois dernières années</div><div style="width:48px;height:4px;background:#0f766e;margin-top:6px;border-radius:2px"></div></td></tr></table>
<table style="border-collapse:collapse;width:100%;margin-bottom:12px">
<tr><td style="width:30%;padding:5px 8px;background:#eef2f7;font-weight:bold">Candidat</td><td style="padding:5px 8px">${esc(c.name)}${c.city ? `, ${esc(c.city)}` : ""}${c.siret ? ` · SIRET ${esc(c.siret)}` : ""}</td></tr>
<tr><td style="padding:5px 8px;background:#eef2f7;font-weight:bold">Acheteur</td><td style="padding:5px 8px">${esc(t.buyer ?? "")}</td></tr>
<tr><td style="padding:5px 8px;background:#eef2f7;font-weight:bold">Consultation</td><td style="padding:5px 8px">${esc(t.title)}${t.reference ? ` (réf. ${esc(t.reference)})` : ""}</td></tr></table>
<table style="border-collapse:collapse;width:100%;font-size:9.5pt"><thead><tr>${th("Année")}${th("Destinataire")}${th("Public / privé")}${th("Nature de la prestation")}${th("Montant HT")}</tr></thead><tbody>
${rows.map((l) => `<tr>${td(esc(f(l.year)))}${td(`<b>${esc(f(l.client))}</b>`)}${td(esc(l.kind))}${td(esc(f(l.service)))}${td(esc(f(l.amount)))}</tr>`).join("")}
</tbody></table>
<p style="margin-top:14px">Le candidat certifie l'exactitude des informations ci-dessus. Les attestations des destinataires peuvent être fournies sur demande de l'acheteur.</p>
${f(sign?.name) ? `<p style="margin-top:18px">${esc(f(sign?.name))}${f(sign?.role) ? `, ${esc(f(sign?.role))}` : ""}${f(sign?.place) && f(sign?.date) ? `<br>À ${esc(f(sign?.place))}, le ${esc(f(sign?.date))}` : ""}</p>` : ""}
${sign?.signature && /^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(sign.signature) && sign.signature.length < 400_000 ? `<img src="${sign.signature}" alt="Signature" width="200" height="72" style="width:200px;height:72px">` : ""}
</body></html>`;
}
