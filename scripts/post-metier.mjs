/**
 * Image « marchés ouverts dans un métier » à publier dans les groupes professionnels (1080 × 1350, double densité).
 * Usage : node scripts/post-metier.mjs donnees.json sortie.png
 * donnees.json : { "nombre": "314", "titre": "marchés de nettoyage<br>ouverts en ce moment", "date": "26 décembre 2026",
 *                  "lignes": [["95", "Locaux et vitrerie", "Commune de Vauréal", "5 février"], …] }   (6 lignes)
 * Chiffres : uniquement les marchés publics avec une date limite à venir (pas les projets à venir).
 */
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

// Playwright est installé sur la machine, hors du projet : chargé à l'ancienne pour être trouvé
const load = createRequire(import.meta.url);
const { chromium } = load("playwright");
const [, , input, output] = process.argv;
const p = JSON.parse(fs.readFileSync(input, "utf8"));
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;");
const logo = "data:image/png;base64," + fs.readFileSync(path.join(import.meta.dirname, "../public/brand/logo.png")).toString("base64");
const css = `*{box-sizing:border-box;margin:0}body{width:1080px;height:1350px;background:#fff;font-family:Inter,Arial,sans-serif;color:#0F2D4A;padding:64px 64px 0;position:relative}
.top{display:flex;justify-content:space-between;align-items:center}.top img{height:66px}.top span{font-size:24px;font-weight:600;color:#0F766E}
.n{font-size:176px;line-height:160px;font-weight:800;letter-spacing:-8px;color:#0F766E;margin-top:42px}
h1{font-size:58px;line-height:66px;font-weight:800;letter-spacing:-1.5px;margin-top:12px}.l{margin-top:34px}
.r{display:flex;align-items:center;gap:26px;padding:17px 0;border-top:2px solid #E2E8F0}
.d{width:74px;height:74px;border-radius:16px;background:#0F766E;color:#fff;font-size:32px;font-weight:800;display:flex;align-items:center;justify-content:center;flex:none}
.x{flex:1}.x b{display:block;font-size:29px;line-height:36px;font-weight:700}.x i{font-style:normal;font-size:24px;line-height:32px;color:#475569}
.f{text-align:right;font-size:20px;color:#64748B;line-height:28px;white-space:nowrap}.f b{display:block;font-size:26px;color:#0F2D4A}
.bas{position:absolute;left:0;right:0;bottom:0;background:#0F2D4A;color:#fff;height:112px;padding:0 64px;display:flex;align-items:center;justify-content:space-between;font-size:28px;font-weight:700}.bas span{font-weight:500;font-size:22px;color:#CBD5E1}`;
(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1080, height: 1350 }, deviceScaleFactor: 2 });
  await page.setContent(`<style>${css}</style><div class="top"><img src="${logo}"><span>Marchés publics, toute la France</span></div><div class="n">${esc(p.nombre)}</div><h1>${p.titre}</h1>
<div class="l">${p.lignes.map(([d, t, a, f]) => `<div class="r"><div class="d">${esc(d)}</div><div class="x"><b>${esc(t)}</b><i>${esc(a)}</i></div><div class="f">à remettre avant le<b>${esc(f)}</b></div></div>`).join("")}</div>
<div class="bas">www.linkprob2b.com<span>Au ${esc(p.date)}</span></div>`);
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(200);
  const free = await page.evaluate(() => document.querySelector(".bas").getBoundingClientRect().top - document.querySelector(".l").getBoundingClientRect().bottom);
  await page.screenshot({ path: output });
  await browser.close();
  console.log(free < 20 ? `ATTENTION : la liste touche le bas (${free} px), raccourcir les titres` : `ok (${Math.round(free)} px libres)`);
})();
