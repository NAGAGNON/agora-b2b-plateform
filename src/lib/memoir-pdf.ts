/**
 * Mise en page professionnelle du mémoire technique, sur le modèle des mémoires remis aux acheteurs publics :
 * page de garde (candidat et acheteur, tableau d'identification), sommaire numéroté, parties et sous-parties
 * numérotées, tableaux à en-tête, références au dossier de consultation en italique, pied de page « Page X sur Y ».
 * Imprimé en PDF depuis le navigateur. Aucune mention du site dans le document.
 */
export type MemoirMeta = {
  title: string;
  buyer: string | null;
  reference: string | null;
  company: { name: string; city: string | null; description: string | null; references: string | null; certifications: string[]; employees: string | null; founded: number | null; logo: string | null };
  date: string;
  buyerLogo?: string | null;
};

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const H1 = /^(\d{1,2})\.\s+(\S.*)$/;
const H2 = /^(\d{1,2}\.\d{1,2})\.?\s+(\S.*)$/;

type Block = { kind: "h1" | "h2" | "p" | "ul" | "table" | "ref"; text?: string; num?: string; items?: string[]; rows?: string[][] };

/** Découpe le texte : 1re ligne = titre, « 1. Titre » = partie, « 1.1 Titre » = sous-partie, lignes « | a | b | » = tableau. */
export function memoirParts(text: string): { title: string | null; blocks: Block[] } {
  const lines = text.replace(/\r/g, "").split("\n");
  let title: string | null = null;
  const blocks: Block[] = [];
  let para: string[] = [];
  const flush = () => {
    if (para.length) blocks.push({ kind: "p", text: para.join(" ").trim() });
    para = [];
  };
  for (let i = 0; i < lines.length; i++) {
    const t = lines[i].trim();
    if (i === 0 && t && !H1.test(t) && !H2.test(t)) {
      title = t;
      continue;
    }
    if (!t) {
      flush();
      continue;
    }
    let m: RegExpExecArray | null;
    if ((m = H2.exec(t))) {
      flush();
      blocks.push({ kind: "h2", num: m[1], text: m[2] });
    } else if ((m = H1.exec(t))) {
      flush();
      blocks.push({ kind: "h1", num: m[1], text: m[2] });
    } else if (/^[-•*]\s+/.test(t)) {
      flush();
      const last = blocks[blocks.length - 1];
      const item = t.replace(/^[-•*]\s+/, "");
      if (last?.kind === "ul") last.items!.push(item);
      else blocks.push({ kind: "ul", items: [item] });
    } else if (/^\|.*\|$/.test(t)) {
      flush();
      if (/^\|[\s:|-]+\|$/.test(t)) continue; // ligne de séparation
      const cells = t.slice(1, -1).split("|").map((c) => c.trim());
      const last = blocks[blocks.length - 1];
      if (last?.kind === "table") last.rows!.push(cells);
      else blocks.push({ kind: "table", rows: [cells] });
    } else if (/^(référence|réf\.)/i.test(t)) {
      flush();
      blocks.push({ kind: "ref", text: t });
    } else para.push(t);
  }
  flush();
  return { title, blocks };
}

export function memoirPdfHtml(text: string, m: MemoirMeta): string {
  const { title, blocks } = memoirParts(text);
  const c = m.company;
  const facts = [
    c.founded ? ["Création", String(c.founded)] : null,
    c.employees ? ["Effectif", c.employees] : null,
    c.city ? ["Implantation", c.city] : null,
    c.certifications.length ? ["Certifications", c.certifications.join(", ")] : null,
  ].filter(Boolean) as [string, string][];
  const toc = blocks.filter((b) => b.kind === "h1" || b.kind === "h2");
  const table = (rows: string[][]) =>
    `<table class="t"><thead><tr>${rows[0].map((h) => `<th>${esc(h)}</th>`).join("")}</tr></thead><tbody>${rows
      .slice(1)
      .map((r) => `<tr>${r.map((x, i) => (i === 0 ? `<td class="k">${esc(x)}</td>` : `<td>${esc(x)}</td>`)).join("")}</tr>`)
      .join("")}</tbody></table>`;
  let section = "";
  const drawn = new Set<string>();
  const chartFor = (rows: string[][]): string => {
    const sec = section.toLowerCase();
    if (/humain|équipe|personnel|organisation/.test(sec) && rows.length > 2 && !drawn.has(sec)) {
      drawn.add(sec);
      const [top, ...rest] = rows.slice(1).map((r) => r[0]);
      return `<div class="org"><div class="box top">${esc(top)}</div><div class="line"></div><div class="row">${rest.map((x) => `<div class="box">${esc(x)}</div>`).join("")}</div><p class="cap">Organisation proposée</p></div>`;
    }
    if (/planning|délai|calendrier/.test(sec)) {
      const items = rows.slice(1).map((r) => ({ name: r[0], span: r.slice(1).map((x) => /(\d+)\s*(?:-|à|au)\s*S?(\d+)/i.exec(x)).find(Boolean) })).filter((x) => x.span);
      if (items.length >= 2) {
        const max = Math.max(...items.map((x) => Number(x.span![2])));
        return `<div class="gantt">${items.map((x) => { const a = Number(x.span![1]), b = Number(x.span![2]); return `<div class="g"><span>${esc(x.name)}</span><div class="bar"><i style="left:${((a - 1) / max) * 100}%;width:${((b - a + 1) / max) * 100}%"></i></div></div>`; }).join("")}<p class="cap">Diagramme de Gantt (en semaines)</p></div>`;
      }
    }
    return "";
  };
  const body = blocks
    .map((b) => {
      switch (b.kind) {
        case "h1":
          section = b.text!;
          return `<h2 id="s${b.num}">${esc(b.num!)}. ${esc(b.text!)}</h2>`;
        case "h2":
          return `<h3>${esc(b.num!)}. ${esc(b.text!)}</h3>`;
        case "ul":
          return `<ul>${b.items!.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>`;
        case "table":
          return b.rows!.length > 1 ? table(b.rows!) + chartFor(b.rows!) : `<p>${esc(b.rows![0].join(" · "))}</p>`;
        case "ref":
          return `<p class="ref">${esc(b.text!)}</p>`;
        default:
          return `<p>${esc(b.text!)}</p>`;
      }
    })
    .join("");
  const mono = (name: string, dark: boolean) => `<div class="mono${dark ? "" : " alt"}">${esc(name.trim().charAt(0).toUpperCase() || "?")}</div>`;
  return `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>${esc(`Mémoire technique - ${c.name}`)}</title>
<style>
@page{size:A4;margin:16mm 15mm 18mm;@bottom-left{content:"${esc(c.name).replace(/"/g, "'")} - Mémoire technique";font:8.5pt Arial,sans-serif;color:#334155}@bottom-right{content:"Page " counter(page) " sur " counter(pages);font:8.5pt Arial,sans-serif;color:#334155}}
@page:first{@bottom-left{content:none}@bottom-right{content:none}}
*{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact}
body{margin:0;font-family:Arial,"Helvetica Neue",sans-serif;color:#1e293b;font-size:10pt;line-height:1.5}
.cover{height:262mm;display:flex;flex-direction:column;page-break-after:always;position:relative;border-top:6mm solid #1e3a5f}
.cover:after{content:"";position:absolute;left:0;right:0;top:0;height:1.5mm;background:linear-gradient(90deg,#0f766e,#2563a8)}
.parties{display:grid;grid-template-columns:1fr 1fr;gap:10mm;text-align:center;margin-top:6mm}
.parties img{max-height:26mm;max-width:55mm;object-fit:contain;margin:0 auto 3mm;display:block}
.mono{width:24mm;height:24mm;margin:0 auto 3mm;border-radius:5mm;background:#1e3a5f;color:#fff;display:flex;align-items:center;justify-content:center;font-size:24pt;font-weight:bold}
.mono.alt{background:#0f766e}
.parties b{display:block;color:#0f172a}.parties span{display:block;color:#475569;font-size:9.5pt}
.ttl{text-align:center;margin:30mm 0 14mm}.ttl h1{font-size:32pt;letter-spacing:.5pt;color:#1e3a5f;margin:0}.ttl h1:after{content:"";display:block;width:24mm;height:1.2mm;border-radius:1mm;background:linear-gradient(90deg,#0f766e,#2563a8);margin:5mm auto 0}
.ttl .s1{margin-top:6mm;font-size:13pt;font-weight:bold;color:#475569}.ttl .s2{margin-top:7mm;font-size:14pt;font-weight:bold;color:#2563a8}
table.t{border-collapse:collapse;width:100%;margin:3mm 0 5mm;font-size:9pt;page-break-inside:auto}
table.t{border-radius:1.5mm;overflow:hidden}table.t tbody tr:nth-child(even) td:not(.k){background:#f8fafc}table.t th{background:#1e3a5f;color:#fff;text-align:left;padding:2mm 2.5mm;font-weight:bold}
table.t td{border-bottom:1px solid #cbd5e1;padding:2mm 2.5mm;vertical-align:top}table.t td.k{background:#eef2f7;font-weight:bold;color:#0f172a}
table.t tr{page-break-inside:avoid}
.toc{page-break-after:always}.toc h2{border:0}.toc p{display:flex;gap:2mm;margin:1.6mm 0}.toc p span:nth-child(2){flex:1;border-bottom:1px dotted #94a3b8;margin-bottom:1.2mm}
.toc .l2{padding-left:6mm;color:#334155;font-size:9.5pt}
h2{font-size:14pt;color:#1e3a5f;margin:8mm 0 3mm;padding:2mm 0 2mm 4mm;border-left:2mm solid #0f766e;background:linear-gradient(90deg,#eef2f7,#fff);page-break-after:avoid}
h3{font-size:11pt;color:#2563a8;margin:5mm 0 2mm;page-break-after:avoid}
p{margin:1.8mm 0;text-align:justify}ul{margin:1.5mm 0 3mm 5mm;padding:0}li{margin:1mm 0}
.org{text-align:center;margin:3mm 0 6mm;page-break-inside:avoid}.org .box{display:inline-block;background:#2563a8;color:#fff;border-radius:2mm;padding:2.5mm 4mm;font-size:8.5pt;font-weight:bold;margin:1.5mm}.org .top{background:#1e3a5f}.org .line{width:1px;height:5mm;background:#1e3a5f;margin:0 auto}.org .row .box{background:#0f766e}
.gantt{margin:3mm 0 6mm;page-break-inside:avoid}.g{display:flex;align-items:center;gap:3mm;margin:1.5mm 0;font-size:8.5pt}.g span{width:45mm;flex:none}.bar{position:relative;flex:1;height:4mm;background:#eef2f7;border-radius:1mm}.bar i{position:absolute;top:0;bottom:0;background:#2563a8;border-radius:1mm}
.cap{text-align:center;font-style:italic;font-size:8pt;color:#64748b}
.ref{font-style:italic;font-size:8.5pt;color:#475569}
.facts{display:grid;grid-template-columns:repeat(2,1fr);gap:3mm;margin:3mm 0 5mm}.fact{border-left:3px solid #2563a8;background:#f1f5f9;padding:2.5mm 3.5mm}.fact span{display:block;font-size:8.5pt;color:#64748b}.fact b{color:#0f172a}
</style></head><body>
<div class="cover">
  <div class="parties">
    <div>${c.logo ? `<img src="${esc(c.logo)}" alt="">` : mono(c.name, true)}<b>${esc(c.name)}</b>${c.city ? `<span>${esc(c.city)}</span>` : ""}</div>
    <div>${m.buyerLogo ? `<img src="${esc(m.buyerLogo)}" alt="">` : mono(m.buyer ?? "A", false)}<b>${esc(m.buyer ?? "Acheteur")}</b></div>
  </div>
  <div class="ttl"><h1>Mémoire technique</h1><div class="s1">${esc(title ?? m.title)}</div>${title && title !== m.title ? `<div class="s2">${esc(m.title)}</div>` : ""}</div>
  <table class="t" style="margin-top:auto"><thead><tr><th style="width:38%">Donnée</th><th>Information</th></tr></thead><tbody>
    <tr><td class="k">Acheteur</td><td>${esc(m.buyer ?? "")}</td></tr>
    <tr><td class="k">Consultation</td><td>${esc(m.title)}</td></tr>
    ${m.reference ? `<tr><td class="k">Référence</td><td>${esc(m.reference)}</td></tr>` : ""}
    <tr><td class="k">Candidat</td><td>${esc(c.name)}${c.city ? `, ${esc(c.city)}` : ""}</td></tr>
    <tr><td class="k">Date</td><td>${esc(m.date)}</td></tr>
  </tbody></table>
</div>
${toc.length ? `<div class="toc"><h2>Table des matières</h2>${facts.length || c.description ? `<p><span>Présentation de l'entreprise</span><span></span></p>` : ""}${toc.map((b) => `<p class="${b.kind === "h2" ? "l2" : ""}"><span>${esc(b.num!)}. ${esc(b.text!)}</span><span></span></p>`).join("")}</div>` : ""}
${facts.length || c.description ? `<h2>Présentation de l'entreprise</h2>${c.description ? `<p>${esc(c.description)}</p>` : ""}${facts.length ? `<div class="facts">${facts.map(([k, v]) => `<div class="fact"><span>${esc(k)}</span><b>${esc(v)}</b></div>`).join("")}</div>` : ""}${c.references ? `<h3>Références</h3><p>${esc(c.references).replace(/\n/g, "<br>")}</p>` : ""}` : ""}
${body}
<script>window.onload=function(){setTimeout(function(){window.print()},400)}</script>
</body></html>`;
}

/** Ce qui manque pour un mémoire complet (le téléchargement attend que tout soit rempli). */
export function memoirMissing(text: string, m: Omit<MemoirMeta, "date">): { label: string; href?: string }[] {
  const out: { label: string; href?: string }[] = [];
  const todo = (text.match(/\[À compléter/g) ?? []).length;
  const { blocks } = memoirParts(text);
  const parts = blocks.filter((b) => b.kind === "h1").length;
  if (!m.company.logo) out.push({ label: "Le logo de votre entreprise (page de garde)", href: "/dashboard/entreprise#logo" });
  if (!m.company.description?.trim()) out.push({ label: "La présentation de votre entreprise", href: "/dashboard/entreprise#f-description" });
  if (!m.company.references?.trim()) out.push({ label: "Vos références (travaux comparables)", href: "/dashboard/entreprise#f-referencesText" });
  if (parts < 3) out.push({ label: "Au moins 3 parties rédigées (moyens humains, moyens matériels, méthode…)" });
  if (todo) out.push({ label: `${todo} passage${todo > 1 ? "s" : ""} « [À compléter] » dans le texte` });
  return out;
}
