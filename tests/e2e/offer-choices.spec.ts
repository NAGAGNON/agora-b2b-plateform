import { config } from "dotenv";
import { expect, test } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { RUN, login, newPage } from "./helpers";

config({ path: ".env.local" });
const db = createClient(process.env.SUPABASE_URL!, (process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY)!, { auth: { persistSession: false } });
const T = `E2E ${RUN} Maintenance des compresseurs du port de Brest`;
let id = "";
let others: string[] = [];

test.beforeAll(async () => {
  const { data: o, error } = await db
    .from("opportunities")
    .insert({
      type: "EXTERNAL_OPPORTUNITY",
      origin: "EXTERNAL",
      status: "PUBLISHED",
      visibility: "PUBLIC",
      is_demo: false,
      title: T,
      summary: "Maintenance préventive et curative des compresseurs d'air du port.",
      description: "Marché de maintenance préventive et curative des compresseurs d'air.",
      sector_slug: "maintenance-industrielle",
      department_code: "29",
      region: "Bretagne",
      city: "Brest",
      external_buyer_name: "Port de Brest (test)",
      response_deadline: new Date(Date.now() + 20 * 86_400_000).toISOString(),
      published_at: new Date().toISOString(),
    })
    .select("id")
    .single();
  if (error) throw error;
  id = o.id;
  // Assez d'offres ailleurs en France pour que l'encadré « Pour vous » ait du sens (plus de 20 résultats)
  const { data: more, error: e2 } = await db
    .from("opportunities")
    .insert(
      Array.from({ length: 21 }, (_, i) => ({
        type: "EXTERNAL_OPPORTUNITY",
        origin: "EXTERNAL",
        status: "PUBLISHED",
        visibility: "PUBLIC",
        is_demo: false,
        title: `E2E ${RUN} Compresseurs d'air, lot ${i + 1}`,
        summary: "Maintenance de compresseurs d'air.",
        description: "Marché de maintenance de compresseurs d'air.",
        sector_slug: "maintenance-industrielle",
        department_code: "69",
        region: "Auvergne-Rhône-Alpes",
        city: "Lyon",
        external_buyer_name: "Acheteur de test",
        response_deadline: new Date(Date.now() + 20 * 86_400_000).toISOString(),
        published_at: new Date().toISOString(),
      })),
    )
    .select("id");
  if (e2) throw e2;
  others = (more ?? []).map((x) => x.id);
});

test.afterAll(async () => {
  if (!id) return;
  await db.from("favorites").delete().eq("opportunity_id", id);
  await db.from("application_prompts").delete().eq("opportunity_id", id);
  await db.from("pipeline_items").delete().eq("opportunity_id", id);
  await db.from("opportunities").delete().eq("id", id);
  if (others.length) await db.from("opportunities").delete().in("id", others);
});

test("offre : « Je postule à cette offre », garder pour plus tard, pas pour moi, barre fixe sur téléphone", async ({ browser }) => {
  test.setTimeout(120_000);
  const page = await newPage(browser);
  await page.setViewportSize({ width: 390, height: 844 });
  await login(page, "fournisseur@demo.linkprob2b.test");
  await page.goto(`/opportunites/${id}`);
  await expect(page.getByTestId("offer-interested")).toContainText("Je postule à cette offre");
  await page.getByTestId("offer-later").click();
  await expect(page.getByTestId("offer-later")).toContainText("Gardée");
  await page.getByTestId("offer-not-for-me").click();
  await expect(page.getByRole("status").filter({ hasText: "C'est noté" })).toBeVisible();
  // « Plus tard / Pas pour moi » sont en bas : on remonte, le bouton principal est visible, pas de barre
  await page.evaluate(() => window.scrollTo(0, 0));
  await expect(page.getByTestId("offer-sticky")).toHaveAttribute("aria-hidden", "true");
  // En faisant défiler, le bouton principal reste accessible en bas de l'écran
  await page.mouse.wheel(0, 1600);
  await expect(page.getByTestId("offer-sticky")).toHaveAttribute("aria-hidden", "false");
  await page.getByTestId("offer-sticky").getByRole("link").click({ timeout: 15_000 });
  await expect(page).toHaveURL(new RegExp(`/dashboard/candidatures/${id}`));
});

test("recherche dans toute la France : les offres de la zone de l'entreprise d'abord", async ({ browser }) => {
  const page = await newPage(browser);
  await login(page, "fournisseur@demo.linkprob2b.test");
  await page.goto("/opportunites?q=compresseurs");
  const block = page.getByTestId("for-you");
  await expect(block).toContainText("Finistère");
  await expect(block.getByRole("link", { name: T })).toBeVisible();
  await block.getByRole("link", { name: /du département Finistère/ }).click();
  await expect(page).toHaveURL(/departement=29/);
  await expect(page.getByTestId("for-you")).toHaveCount(0);
  // Courte liste : pas d'encadré (l'offre n'apparaît pas en double)
  await page.goto(`/opportunites?q=${encodeURIComponent("pompes de relevage du port")}`);
  await expect(page.getByTestId("for-you")).toHaveCount(0);
});
