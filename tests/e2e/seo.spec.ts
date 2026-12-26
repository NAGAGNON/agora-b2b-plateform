import { config } from "dotenv";
import { expect, test } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { RUN, login, newPage, expectNotFound } from "./helpers";

config({ path: ".env.local" });
const db = createClient(process.env.SUPABASE_URL!, (process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY)!, { auth: { persistSession: false } });
const slug = `analyse-e2e-${RUN.toLowerCase()}`;

test.beforeAll(async () => {
  const { error } = await db.from("articles").insert({
    slug,
    topic_key: `e2e:${RUN}`,
    title: `Analyse E2E ${RUN} des marchés informatiques`,
    description: "Analyse de test : 6 opportunités ouvertes en Finistère, d'après BOAMP et TED.",
    body: {
      title: "x",
      description: "x",
      intro: "Au 7 octobre 2026, 6 opportunités sont ouvertes.",
      sections: [{ heading: "Vue d'ensemble", paragraphs: ["Données BOAMP et TED."] }],
      faq: [{ question: "D'où viennent les données ?", answer: "Des avis officiels BOAMP et TED." }],
    },
    facts: {
      theme: "Département : Finistère",
      periode: "octobre 2026",
      date_des_donnees: "7 octobre 2026",
      opportunites_ouvertes: 6,
      dont_marches_publics_externes: 6,
      date_limite_dans_les_30_jours: 4,
      par_secteur: [{ name: "Informatique", count: 4 }, { name: "Nettoyage", count: 2 }],
      principaux_acheteurs: [{ name: "REGION BRETAGNE", count: 2 }, { name: "Région Bretagne", count: 1 }, { name: "Ville de Brest", count: 1 }],
      prochaines_dates_limites: [],
      sources: "BOAMP et TED.",
    },
    status: "PUBLISHED",
    published_at: new Date().toISOString(),
  });
  if (error) throw error;
});
test.afterAll(async () => {
  await db.from("articles").delete().eq("slug", slug);
});

const jsonLd = async (page: import("@playwright/test").Page) =>
  (await page.locator('script[type="application/ld+json"]').allTextContents()).flatMap((t) => {
    const d = JSON.parse(t);
    return Array.isArray(d) ? d : [d];
  }) as { "@type": string }[];

test("SEO : analyses publiées, données structurées, sitemap et clé IndexNow", async ({ browser }) => {
  const page = await newPage(browser);
  await page.goto("/analyses");
  await page.getByRole("link", { name: new RegExp(`Analyse E2E ${RUN}`) }).click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText(`Analyse E2E ${RUN}`);
  await expect(page.getByText("Rédigé par")).toBeVisible();
  await expect(page.getByText(/intelligence artificielle/)).toHaveCount(0);
  // Couverture générée et graphiques issus des données (libellés fusionnés : Région Bretagne = 3)
  const cover = await page.request.get(`/visuels/analyses/${slug}`);
  expect(cover.status()).toBe(200);
  expect(cover.headers()["content-type"]).toContain("image/png");
  await expect(page.getByRole("img", { name: /opportunités ouvertes/ })).toBeVisible();
  await expect(page.locator("figcaption", { hasText: "Opportunités par secteur" })).toBeVisible();
  await expect(page.getByRole("row", { name: /Région Bretagne 3 consultations/ })).toBeAttached();
  const types = (await jsonLd(page)).map((d) => d["@type"]);
  expect(types).toEqual(expect.arrayContaining(["Organization", "WebSite", "Article", "BreadcrumbList", "FAQPage"]));

  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Analyses des marchés" })).toBeVisible();
  await page.goto("/faq");
  expect((await jsonLd(page)).map((d) => d["@type"])).toContain("FAQPage");
  // Recherche et fiches réservées aux membres
  await login(page, "fournisseur@demo.linkprob2b.test");
  await page.goto("/opportunites");
  await page.locator("article h2 a").first().click();
  await page.waitForURL(/\/opportunites\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("navigation", { name: "Fil d'Ariane" })).toBeVisible();
  expect((await jsonLd(page)).map((d) => d["@type"])).toContain("BreadcrumbList");

  const sitemap = await (await page.request.get("/sitemap.xml")).text();
  expect(sitemap).toContain("/analyses</loc>");
  // Plan du site généré à chaque lecture : contenu de la base inclus (pas seulement les pages fixes)
  expect(sitemap).toContain(`/analyses/${slug}</loc>`);
  const key = await page.request.get("/indexnow.txt");
  expect(key.status()).toBe(200);
  expect((await key.text()).trim()).toMatch(/^[a-f0-9]{32}$/);
});

test("administration des articles : réglages et dépublication", async ({ browser }) => {
  const page = await newPage(browser);
  await login(page, "admin@demo.linkprob2b.test");
  await page.goto("/admin/articles");
  await expect(page.getByRole("heading", { name: /Articles/ }).first()).toBeVisible();
  await expect(page.getByText("ANTHROPIC_API_KEY").first()).toBeVisible();
  const row = page.locator("li", { hasText: `Analyse E2E ${RUN}` });
  await row.getByRole("button", { name: "Dépublier" }).click();
  await expect(row.getByRole("button", { name: "Publier" })).toBeVisible();
  const anonPage = await newPage(browser);
  await expectNotFound(anonPage, await anonPage.goto(`/analyses/${slug}`));
});

test("Google reçoit le contenu, le titre et l'adresse canonique directement dans la page", async ({ request }) => {
  // Le contenu arrivait caché en bas de page, après un écran « Chargement… », et le titre hors de l'en-tête :
  // il fallait exécuter le JavaScript de chaque page pour la lire (corrigé le 26/12).
  const robots = {
    Google: "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
    ChatGPT: "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; OAI-SearchBot/1.0; +https://openai.com/searchbot",
    visiteur: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Safari/604.1",
  };
  for (const [name, ua] of Object.entries(robots)) {
    for (const path of ["/", "/acheteurs", "/opportunites/travaux-btp", "/ressources", "/tarifs"]) {
      const html = await (await request.get(path, { headers: { "user-agent": ua } })).text();
      const main = /<main\b[\s\S]*?<\/main>/.exec(html)?.[0] ?? "";
      expect(main, `${name} ${path} : titre visible dans le contenu`).toMatch(/<h1\b/);
      expect(main, `${name} ${path} : pas d'écran de chargement à la place du contenu`).not.toContain("Chargement…");
      expect(html, `${name} ${path} : aucun bloc envoyé caché, à faire apparaître par JavaScript`).not.toContain('<div hidden id="S:');
      // L'écran de chargement faisait un mot ; une page sans donnée (base neuve) en garde plusieurs dizaines
      expect(main.replace(/<[^>]+>/g, " ").trim().split(/\s+/).length, `${name} ${path} : texte dans le contenu`).toBeGreaterThan(50);
      if (name === "visiteur") continue;
      const head = html.slice(0, html.indexOf("</head>"));
      expect(head, `${name} ${path} : titre dans l'en-tête`).toContain("<title>");
      expect(head, `${name} ${path} : description dans l'en-tête`).toContain('name="description"');
      expect(head, `${name} ${path} : adresse canonique dans l'en-tête`).toContain('rel="canonical"');
    }
  }
});

test("nouvelles pages transport : conseils du métier et règles officielles visibles sans compte", async ({ page }) => {
  for (const [slug, label, rule] of [
    ["transport-pharmaceutique-sanitaire", "Transport pharmaceutique et sanitaire", "agrément de l'agence régionale de santé"],
    ["coursier-courrier-colis", "Coursier, courrier et colis", "Autorisation de l'Arcep"],
  ]) {
    await page.goto(`/opportunites/transport-logistique/${slug}`);
    await expect(page.getByRole("heading", { level: 1 })).toContainText(label);
    const guide = page.getByTestId("sector-guide");
    await expect(guide).toContainText(rule);
    // La recherche technique de la page (« … OR … ») n'est jamais montrée au visiteur
    await expect(page.locator("main")).not.toContainText(" OR ");
    await expect(guide.getByRole("link", { name: /Service-Public/ })).toHaveAttribute("href", /entreprendre\.service-public\.gouv\.fr/);
  }
  // Accessibles depuis la page du métier
  await page.goto("/opportunites/transport-logistique");
  await expect(page.locator('a[href="/opportunites/transport-logistique/coursier-courrier-colis"]').first()).toBeAttached();
});
