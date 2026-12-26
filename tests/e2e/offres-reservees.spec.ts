import { config } from "dotenv";
import { expect, test } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { RUN, newPage } from "./helpers";

config({ path: ".env.local" });
const db = createClient(process.env.SUPABASE_URL!, (process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY)!, { auth: { persistSession: false } });

/*
 * RÈGLE DU FONDATEUR (26/12/2026), à ne jamais assouplir sans son accord écrit : sans compte, une offre
 * est verrouillée. Le visiteur voit le cadenas, l'essentiel et un petit début de résumé, rien d'autre.
 */
test("règle : sans compte, l'offre est verrouillée et le détail n'est jamais envoyé", async ({ browser }) => {
  // Offre créée pour ce test : le résultat ne dépend pas des données présentes
  const official = `https://exemple.fr/avis-officiel-${RUN}`;
  const { data: o, error } = await db
    .from("opportunities")
    .insert({
      type: "EXTERNAL_OPPORTUNITY",
      origin: "EXTERNAL",
      status: "PUBLISHED",
      visibility: "PUBLIC",
      is_demo: false,
      title: `E2E ${RUN} Entretien des bureaux de la mairie`,
      summary: "Entretien des bureaux.",
      description: `Entretien quotidien des bureaux et des vestiaires de la collectivité, avec fourniture des produits. ${"Le titulaire respecte le planning transmis par le service. ".repeat(12)}DETAIL-RESERVE-AUX-MEMBRES`,
      sector_slug: "nettoyage-proprete",
      department_code: "29",
      region: "Bretagne",
      city: "Brest",
      external_buyer_name: "Ville de test",
      response_deadline: new Date(Date.now() + 20 * 86_400_000).toISOString(),
      published_at: new Date().toISOString(),
    })
    .select("id")
    .single();
  if (error) throw error;
  const { data: origin } = await db.from("external_sources").select("id").limit(1).single();
  const saved = await db.from("opportunity_sources").insert({ opportunity_id: o.id, source_id: origin!.id, original_url: official, is_primary: true });
  if (saved.error) throw saved.error;
  await db.from("opportunity_facts").upsert({ opportunity_id: o.id, facts: { description: "AVIS-RESERVE-AUX-MEMBRES", lots: ["LOT-RESERVE-A", "LOT-RESERVE-B"], lotsCount: 2, months: 48, amount: 123456, criteria: [], visit: false } });
  try {
    for (const viewport of [{ width: 390, height: 844 }, { width: 1280, height: 900 }]) {
      const page = await newPage(browser, viewport);
      await page.goto(`/opportunites/${o.id}`);
      await expect(page.getByText("Créez votre compte pour accéder à cette offre")).toBeVisible();
      await expect(page.getByText("Descriptif complet, documents, lien officiel et fiche de l'acheteur réservés aux membres")).toBeVisible();
      const button = page.getByTestId("gate-top-signup");
      await expect(button).toBeInViewport();
      await expect(button).toHaveAttribute("href", new RegExp(`^/inscription\\?suite=.*${o.id}`));
      // Le texte du bouton tient dans le bouton, téléphone compris
      expect(await button.evaluate((b) => b.scrollWidth - b.clientWidth)).toBeLessThanOrEqual(0);
      const html = await page.content();
      expect(html).toContain("Entretien quotidien des bureaux");
      for (const secret of ["DETAIL-RESERVE-AUX-MEMBRES", "AVIS-RESERVE-AUX-MEMBRES", "LOT-RESERVE", "123456", "123 456", official]) expect(html).not.toContain(secret);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    }
  } finally {
    await db.from("opportunity_facts").delete().eq("opportunity_id", o.id);
    await db.from("opportunity_sources").delete().eq("opportunity_id", o.id);
    await db.from("opportunities").delete().eq("id", o.id);
  }
});

test("règle : sans compte, la liste des opportunités et l'annuaire mènent à l'inscription", async ({ browser }) => {
  const page = await newPage(browser);
  for (const [path, suite] of [
    ["/opportunites", "%2Fopportunites$"],
    ["/opportunites?q=nettoyage", "%2Fopportunites%3Fq%3Dnettoyage"],
    ["/opportunites?page=2", "%2Fopportunites%3Fpage%3D2"],
    ["/opportunites?utm_source=linkedin", "%2Fopportunites"],
    ["/entreprises", "%2Fentreprises$"],
    ["/entreprises?q=nettoyage", "%2Fentreprises%3Fq%3Dnettoyage"],
  ]) {
    await page.goto(path);
    await expect(page).toHaveURL(new RegExp(`/inscription\\?suite=${suite}`));
  }
});
