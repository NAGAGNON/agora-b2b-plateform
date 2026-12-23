/** Retour d'une campagne : fenêtre à la connexion, encart prioritaire, suite donnée par le client. */
import { config } from "dotenv";
import { expect, test } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { login, newPage } from "./helpers";

config({ path: ".env.local" });
const db = createClient(process.env.SUPABASE_URL!, (process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY)!, { auth: { persistSession: false } });
let id = "";
let companyId = "";

test.beforeAll(async () => {
  const { data: u } = await db.from("users").select("id").eq("email", "fournisseur@demo.linkprob2b.test").single();
  const { data: m } = await db.from("company_members").select("company_id").eq("user_id", u!.id).limit(1).single();
  companyId = m!.company_id;
  const { data, error } = await db
    .from("company_contacts")
    .insert({ company_id: companyId, kind: "REPLY", name: "E2E SOLEIL", company: "E2E SOLEIL", activity: "Installation électrique", city: "Rennes", email: "contact@soleil.example", phone: "06 00 00 00 20", message: "Oui pourquoi pas, appelez-moi." })
    .select("id")
    .single();
  if (error) throw error;
  id = data!.id;
});
test.afterAll(async () => {
  await db.from("company_contacts").delete().eq("id", id);
});

test("retour de campagne : fenêtre à la connexion, « plus tard », encart puis suite donnée", async ({ browser }) => {
  const page = await newPage(browser, { width: 390, height: 844 });
  await login(page, "fournisseur@demo.linkprob2b.test");
  await page.goto("/dashboard");
  const modal = page.getByTestId("returns-modal");
  await expect(modal).toBeVisible();
  await expect(modal.getByTestId("return-call")).toHaveAttribute("href", "tel:0600000020");
  await expect(modal).toContainText("Oui pourquoi pas");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
  await expect.poll(async () => (await db.from("company_contacts").select("seen_at").eq("id", id).single()).data?.seen_at).not.toBeNull();
  await modal.getByRole("button", { name: /Plus tard/ }).click();
  await expect(modal).toHaveCount(0);

  // Les fiches d'offres et les candidatures : aucune fenêtre
  await page.goto("/dashboard/candidatures");
  await page.waitForTimeout(800);
  await expect(page.getByTestId("returns-modal")).toHaveCount(0);

  // Il reste en haut de l'espace tant qu'il n'est pas traité
  await page.goto("/dashboard");
  const todo = page.getByTestId("returns-todo");
  await expect(todo).toContainText("attend votre appel");
  await todo.getByRole("button", { name: "Appeler ou écrire" }).click();
  await todo.getByTestId("return-talked").click();
  await expect(todo).toHaveCount(0);
  const { data: row } = await db.from("company_contacts").select("handled_at, outcome").eq("id", id).single();
  expect(row!.outcome).toBe("TALKED");
  expect(row!.handled_at).not.toBeNull();
});
