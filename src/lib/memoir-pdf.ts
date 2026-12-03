/**
 * Mise en page professionnelle du mémoire technique (page de garde, sommaire, présentation de l'entreprise,
 * parties numérotées), à imprimer en PDF depuis le navigateur. Aucune mention du site dans le document.
 */
export type MemoirMeta = {
  title: string;
  buyer: string | null;
  reference: string | null;
  company: { name: string; city: string | null; description: string | null; references: string | null; certifications: string[]; employees: string | null; founded: number | null; logo: string | null };
  date: string;
};

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Découpe le texte : 1re ligne = titre, « 1. Titre » = partie. */
export function memoirParts(text: string): { title: string | null; parts: { heading: string; body: string[] }[] } {
  const lines = text.split("\n");
  let title: string | null = null;
  const parts: { heading: string; body: string[] }[] = [];
  lines.forEach((l, i) => {
    const t = l.trim();
    if (i === 0 && t && !/^\d{1,2}\.\s+\S/.test(t)) {
      title = t;
      return;
    }
    if (/^\d{1,2}\.\s+\S/.test(t)) parts.push({ heading: t, body: [] });
    else if (parts.length) parts[parts.length - 1].body.push(l);
    else if (t) {
      if (!parts.length) parts.push({ heading: "", body: [] });
      parts[0].body.push(l);
    }
  });
  return { title, parts };
}

export function memoirPdfHtml(text: string, m: MemoirMeta): string {
  const { title, parts } = memoirParts(text);
  const c = m.company;
  const facts = [
    c.founded ? ["Création", String(c.founded)] : null,
    c.employees ? ["Effectif", c.employees] : null,
    c.city ? ["Implantation", c.city] : null,
    c.certifications.length ? ["Certifications", c.certifications.join(", ")] : null,
  ].filter(Boolean) as [string, string][];
  const para = (b: string[]) =>
    b
      .join("\n")
      .split(/\n{2,}/)
      .map((p) => p.trim())
      .filter(Boolean)
      .map((p) =>
        /^[-•]\s/m.test(p)
          ? `<ul>${p
              .split("\n")
              .map((x) => x.replace(/^[-•]\s*/, "").trim())
              .filter(Boolean)
              .map((x) => `<li>${esc(x)}</li>`)
              .join("")}</ul>`
          : `<p>${esc(p).replace(/\n/g, "<br>")}</p>`,
      )
      .join("");
  const toc = parts.filter((p) => p.heading);
  return `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>${esc(`Mémoire technique - ${c.name}`)}</title>
<style>
@page{size:A4;margin:18mm 16mm 20mm}
*{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact}body{margin:0;font-family:"Segoe UI",Arial,sans-serif;color:#1e293b;font-size:10.5pt;line-height:1.55}
.cover{height:257mm;display:flex;flex-direction:column;justify-content:space-between;page-break-after:always;padding:10mm 10mm 8mm 16mm;border-left:6mm solid #0f2d4a;background:linear-gradient(160deg,#f0fdfa 0%,#fff 45%)}
.brand{display:flex;align-items:center;gap:14px}.brand img{max-height:22mm;max-width:60mm;object-fit:contain}
.mono{width:20mm;height:20mm;border-radius:5mm;background:#0f2d4a;color:#fff;display:flex;align-items:center;justify-content:center;font-size:20pt;font-weight:800}
.cover h1{font-size:30pt;line-height:1.1;margin:0;color:#0f2d4a}.kicker{color:#0f766e;font-weight:700;letter-spacing:3px;text-transform:uppercase;font-size:10pt;margin-bottom:6mm}
.band{height:3mm;background:linear-gradient(90deg,#0f2d4a,#0f766e);border-radius:2mm;margin:8mm 0}
.meta td{padding:2.5mm 0;vertical-align:top}.meta td:first-child{color:#64748b;width:42mm}
h2{font-size:15pt;color:#0f2d4a;margin:0 0 4mm;padding-bottom:2mm;border-bottom:1.5px solid #cbd5e1;page-break-after:avoid}
section{margin-bottom:9mm;page-break-inside:auto}.num{display:inline-block;min-width:9mm;color:#0f766e}
.toc{page-break-after:always}.toc li{display:flex;justify-content:space-between;border-bottom:1px dotted #cbd5e1;padding:2.5mm 0;list-style:none}
.toc ol{padding:0}
.facts{display:grid;grid-template-columns:repeat(2,1fr);gap:3mm;margin:4mm 0 6mm}.fact{border:1px solid #e2e8f0;border-radius:3mm;padding:3mm 4mm}.fact b{display:block;color:#0f2d4a;font-size:11.5pt}.fact span{color:#64748b;font-size:9pt}
ul{margin:2mm 0 3mm 5mm;padding:0}li{margin:1mm 0}
</style></head><body>
<div class="cover">
  <div class="brand">${c.logo ? `<img src="${esc(c.logo)}" alt="">` : `<div class="mono">${esc(c.name.trim().charAt(0).toUpperCase())}</div>`}<div><b style="font-size:14pt;color:#0f2d4a">${esc(c.name)}</b>${c.city ? `<div style="color:#64748b">${esc(c.city)}</div>` : ""}</div></div>
  <div><div class="kicker">Mémoire technique</div><h1>${esc(title ?? m.title)}</h1><div class="band"></div>
  <table class="meta"><tr><td>Acheteur</td><td><b>${esc(m.buyer ?? "")}</b></td></tr><tr><td>Consultation</td><td>${esc(m.title)}</td></tr>${m.reference ? `<tr><td>Référence</td><td>${esc(m.reference)}</td></tr>` : ""}<tr><td>Candidat</td><td>${esc(c.name)}</td></tr><tr><td>Date</td><td>${esc(m.date)}</td></tr></table></div>
  <div style="color:#94a3b8;font-size:9pt">Document remis dans le cadre de la consultation ci-dessus.</div>
</div>
${toc.length > 1 ? `<div class="toc"><h2>Sommaire</h2><ol>${toc.map((p) => `<li><span>${esc(p.heading)}</span></li>`).join("")}</ol></div>` : ""}
${facts.length || c.description ? `<section><h2>Présentation de ${esc(c.name)}</h2>${c.description ? `<p>${esc(c.description)}</p>` : ""}${facts.length ? `<div class="facts">${facts.map(([k, v]) => `<div class="fact"><span>${esc(k)}</span><b>${esc(v)}</b></div>`).join("")}</div>` : ""}${c.references ? `<p><b>Références :</b><br>${esc(c.references).replace(/\n/g, "<br>")}</p>` : ""}</section>` : ""}
${parts.map((p) => `<section>${p.heading ? `<h2>${esc(p.heading)}</h2>` : ""}${para(p.body)}</section>`).join("")}
<script>window.onload=function(){setTimeout(function(){window.print()},400)}</script>
</body></html>`;
}
