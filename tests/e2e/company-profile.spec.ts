import { config } from "dotenv";
import { expect, test } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { login, newPage } from "./helpers";

config({ path: ".env.local" });
const db = createClient(process.env.SUPABASE_URL!, (process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY)!, { auth: { persistSession: false } });

async function companyOf(email: string) {
  const { data: u } = await db.from("users").select("id").eq("email", email).single();
  const { data: m } = await db.from("company_members").select("company:companies(id, slug, name)").eq("user_id", u!.id).limit(1).single();
  return { user: u!.id as string, ...(m!.company as unknown as { id: string; slug: string; name: string }) };
}

test("annuaire sans compte : première page ouverte, recherche et suite après inscription", async ({ browser }) => {
  const page = await newPage(browser, { width: 390, height: 844 });
  expect((await page.goto("/entreprises"))!.status()).toBe(200);
  await expect(page).toHaveURL(/\/entreprises$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Trouvez l'entreprise qu'il vous faut");
  await expect(page.getByTestId("directory-companies").getByRole("article").first()).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  await page.getByLabel("Métier ou besoin").fill("nettoyage");
  await page.getByLabel("Ville ou département").fill("Rennes, 35");
  await page.getByRole("button", { name: "Rechercher" }).click();
  await expect(page).toHaveURL(/\/inscription\?suite=%2Fentreprises%3Fq%3Dnettoyage/);
  await page.goto("/entreprises?voir=certifiees");
  await expect(page).toHaveURL(/\/inscription\?suite=/);
});

test("annuaire : une image refusée une fois revient toute seule", async ({ browser }) => {
  const page = await newPage(browser);
  let asked = 0;
  await page.route(/\/images\/secteurs\/industrie\.webp/, (route) => (asked++ === 0 ? route.fulfill({ status: 403, body: "" }) : route.continue()));
  await page.goto("/entreprises");
  const loaded = () => page.evaluate(() => [...document.images].some((i) => i.src.includes("/images/secteurs/industrie.webp") && i.naturalWidth > 0));
  await expect.poll(loaded, { timeout: 15_000 }).toBe(true);
  expect(asked).toBeGreaterThan(1);
});

test("fiche entreprise : coordonnées réservées aux membres, mise en relation en un clic, une seule demande", async ({ browser }) => {
  const target = await companyOf("fournisseur2@demo.linkprob2b.test");
  const me = await companyOf("acheteur@demo.linkprob2b.test");
  const pair = [target.id, me.id];
  const clean = async () => {
    await db.from("conversations").delete().eq("direct", true).in("buyer_company_id", pair).in("supplier_company_id", pair);
    await db.from("favorites").delete().eq("user_id", me.user).eq("company_id", target.id);
  };
  const { data: before } = await db.from("company_profiles").select("contact_email, description").eq("company_id", target.id).single();
  await db.from("company_profiles").update({ contact_email: "secret-e2e@exemple.fr", description: "Entretien de locaux professionnels.\nContact : secret-e2e@exemple.fr" }).eq("company_id", target.id);
  await clean();
  try {
    const visitor = await newPage(browser);
    await visitor.goto(`/entreprises/${target.slug}`);
    await expect(visitor.getByRole("heading", { level: 1 })).toContainText(target.name);
    await expect(visitor.getByText("Entretien de locaux professionnels.")).toBeVisible();
    expect(await visitor.content()).not.toContain("secret-e2e@exemple.fr");
    await expect(visitor.getByTestId("introduction")).toHaveAttribute("href", new RegExp(`/inscription\\?suite=.*${target.slug}`));

    const page = await newPage(browser);
    await login(page, "acheteur@demo.linkprob2b.test");
    await page.goto(`/entreprises/${target.slug}`);
    await expect(page.locator("#informations").getByRole("link", { name: "secret-e2e@exemple.fr" })).toBeVisible();
    await page.getByTestId("later").click();
    await expect(page.getByTestId("kept-for-later")).toBeVisible();
    await page.getByTestId("introduction").click();
    await expect(page.getByTestId("interest-card")).toContainText(`Vous échangez avec ${target.name}`);
    await expect(page.getByTestId("introduction-top")).toHaveCount(0);
    const { data: conv } = await db.from("conversations").select("id, messages(body)").eq("direct", true).in("buyer_company_id", pair).in("supplier_company_id", pair).single();
    expect((conv!.messages as { body: string }[]).map((m) => m.body)).toEqual([expect.stringContaining("aimerions être mis en relation")]);

    // L'entreprise elle-même voit où en est sa fiche, sans boutons de contact
    const owner = await newPage(browser);
    await login(owner, "fournisseur2@demo.linkprob2b.test");
    await owner.goto(`/entreprises/${target.slug}`);
    await expect(owner.getByTestId("owner-progress")).toContainText("%");
    await expect(owner.getByTestId("introduction")).toHaveCount(0);
  } finally {
    await db.from("company_profiles").update(before!).eq("company_id", target.id);
    await clean();
  }
});
