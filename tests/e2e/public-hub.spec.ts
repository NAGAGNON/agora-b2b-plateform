import { config } from "dotenv";
import { expect, test } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { newPage } from "./helpers";

config({ path: ".env.local" });
const db = createClient(process.env.SUPABASE_URL!, (process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY)!, { auth: { persistSession: false } });

test("opportunités sans compte : première page ouverte, recherche et suite après inscription", async ({ browser }) => {
  const page = await newPage(browser);
  const res = await page.goto("/opportunites");
  expect(res!.status()).toBe(200);
  await expect(page).toHaveURL(/\/opportunites$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Explorer les opportunités");
  await expect(page.getByTestId("hub-offers").getByRole("article").first()).toBeVisible();
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", /\/opportunites$/);
  await expect(page.locator('meta[name="robots"][content*="noindex"]')).toHaveCount(0);
  await expect(page.getByTestId("hub-signup").getByRole("link", { name: "Créer mon compte gratuit" })).toHaveAttribute("href", /inscription\?suite=%2Fopportunites/);
  // Un lien de publicité ou de partage n'est pas un filtre
  await page.goto("/opportunites?utm_source=linkedin");
  await expect(page.getByTestId("hub-offers")).toBeVisible();
  // Recherche, filtre ou page suivante : compte demandé, puis retour sur la recherche
  await page.getByLabel("Métier, mot-clé ou ville").fill("nettoyage");
  await page.getByRole("button", { name: "Rechercher" }).click();
  await expect(page).toHaveURL(/\/inscription\?suite=%2Fopportunites%3Fq%3Dnettoyage/);
  await page.goto("/opportunites?page=2");
  await expect(page).toHaveURL(/\/inscription\?suite=/);
});

test("offre sans compte : ce que demande l'acheteur est affiché, le reste demande un compte", async ({ browser }) => {
  const { data: o } = await db.from("opportunities").select("id").eq("origin", "EXTERNAL").eq("status", "PUBLISHED").eq("visibility", "PUBLIC").order("id").range(1, 1).single();
  await db.from("opportunity_facts").upsert({ opportunity_id: o!.id, facts: { description: "Entretien des bureaux et des vestiaires, cinq jours par semaine, avec fourniture des produits.", lots: ["Bureaux", "Vestiaires"], lotsCount: 2, months: 48, amount: 120000, criteria: [{ label: "Prix secret", weight: 60 }], visit: false } });
  try {
    const page = await newPage(browser, { width: 390, height: 844 });
    await page.goto(`/opportunites/${o!.id}`);
    const facts = page.getByTestId("offer-facts");
    await expect(facts).toContainText("Entretien des bureaux et des vestiaires");
    await expect(facts).toContainText("4 ans");
    await expect(facts).toContainText("Vestiaires");
    await expect(page.getByTestId("gate-locked")).toContainText("1 critère");
    // Le détail des critères de notation n'est jamais envoyé au navigateur
    const html = await page.content();
    expect(html).not.toContain("Prix secret");
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  } finally {
    await db.from("opportunity_facts").delete().eq("opportunity_id", o!.id);
  }
});

test("sans compte : une seule offre en aperçu, les suivantes demandent un compte", async ({ browser }) => {
  const { data: rows } = await db.from("opportunities").select("id").eq("origin", "EXTERNAL").eq("status", "PUBLISHED").eq("visibility", "PUBLIC").gt("response_deadline", new Date().toISOString()).order("id").range(4, 5);
  const [first, second] = rows!.map((r) => r.id as string);
  const SECRET = "Texte de l'acheteur réservé aux membres, jamais envoyé.";
  await db.from("opportunity_facts").upsert([first, second].map((opportunity_id) => ({ opportunity_id, facts: { description: SECRET, lots: [], lotsCount: 0, months: 12, amount: null, criteria: [], visit: false } })));
  try {
    const page = await newPage(browser, { width: 390, height: 844 });
    await page.goto(`/opportunites/${first}`);
    await expect(page.getByTestId("offer-facts")).toContainText(SECRET);
    await expect.poll(async () => (await page.context().cookies()).find((c) => c.name === "lp_apercu")?.value).toBe(first);
    // Deuxième offre : titre et date limite seulement, le texte n'est même pas dans la page
    await page.goto(`/opportunites/${second}`);
    await expect(page.getByTestId("gate-preview-used")).toBeVisible();
    await expect(page.getByTestId("gate-top-signup")).toBeInViewport();
    await expect(page.getByTestId("gate-top-signup")).toHaveAttribute("href", new RegExp(`^/inscription\\?suite=.*${second}`));
    await expect(page.getByTestId("offer-facts")).toHaveCount(0);
    expect((await page.locator("main").innerHTML()).includes("réservé aux membres, jamais envoyé")).toBe(false);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    // L'offre déjà lue reste lisible ; un nouveau visiteur (ou un moteur de recherche) voit l'aperçu de la deuxième
    await page.goto(`/opportunites/${first}`);
    await expect(page.getByTestId("offer-facts")).toContainText(SECRET);
    const other = await newPage(browser);
    await other.goto(`/opportunites/${second}`);
    await expect(other.getByTestId("offer-facts")).toContainText(SECRET);
  } finally {
    await db.from("opportunity_facts").delete().in("opportunity_id", [first, second]);
  }
});
