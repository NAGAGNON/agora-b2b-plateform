import { config } from "dotenv";
import { expect, test } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { RUN, login, newPage } from "./helpers";

config({ path: ".env.local" });
const db = createClient(process.env.SUPABASE_URL!, (process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY)!, { auth: { persistSession: false } });
let id = "";

test.beforeAll(async () => {
  const { data: u } = await db.from("users").select("id").eq("email", "acheteur@demo.linkprob2b.test").single();
  const { data: m } = await db.from("company_members").select("company_id").eq("user_id", u!.id).limit(1).single();
  const { data: o, error } = await db
    .from("opportunities")
    .insert({
      type: "EXTERNAL_OPPORTUNITY", origin: "EXTERNAL", status: "PUBLISHED", visibility: "PUBLIC", is_demo: false,
      title: `E2E ${RUN} Entretien des espaces verts`, summary: "Entretien des espaces verts.", description: "Marché d'entretien des espaces verts de la commune.",
      sector_slug: "espaces-verts", department_code: "29", region: "Bretagne", city: "Brest", external_buyer_name: "Ville de test",
      response_deadline: new Date(Date.now() + 20 * 86_400_000).toISOString(), published_at: new Date().toISOString(),
    })
    .select("id")
    .single();
  if (error) throw error;
  id = o.id;
  await db.from("pipeline_items").insert({ company_id: m!.company_id, opportunity_id: id, stage: "RESPONSE_PREPARING" });
});

test.afterAll(async () => {
  if (!id) return;
  await db.from("application_journal").delete().eq("opportunity_id", id);
  await db.from("application_followers").delete().eq("opportunity_id", id);
  await db.from("pipeline_items").delete().eq("opportunity_id", id);
  await db.from("opportunities").delete().eq("id", id);
});

test("Candidature encore « à l'étude » : on arrive directement sur le guide de dépôt, étape 1 ouverte", async ({ browser }) => {
  test.setTimeout(90_000);
  await db.from("pipeline_items").update({ stage: "DETECTED", guide_done: [] }).eq("opportunity_id", id);
  const page = await newPage(browser, { width: 390, height: 844 });
  await login(page, "acheteur@demo.linkprob2b.test");
  await page.goto(`/dashboard/candidatures/${id}`);
  const panel = page.getByTestId("deposit-panel");
  await expect(panel).toBeVisible();
  await expect(panel.getByTestId("deposit-step-1")).toHaveAttribute("aria-expanded", "true");
  await expect(page.getByRole("button", { name: /Oui, je prépare ma candidature/ })).toHaveCount(0);
});

test("Guide de dépôt en 3 étapes : encart en tête, vérification de l'éligibilité avant de déposer", async ({ browser }) => {
  test.setTimeout(90_000);
  await db.from("pipeline_items").update({ stage: "RESPONSE_PREPARING", guide_done: [] }).eq("opportunity_id", id);
  const page = await newPage(browser, { width: 390, height: 844 });
  await login(page, "acheteur@demo.linkprob2b.test");
  await page.goto(`/dashboard/candidatures/${id}`);
  const panel = page.getByTestId("deposit-panel");
  await expect(panel).toBeVisible();
  await expect(panel).toContainText("Comment déposer votre candidature");
  // Une étape à la fois : « C'est fait » ouvre la suivante
  await panel.getByTestId("deposit-next-1").click();
  await expect(panel.getByTestId("deposit-step-2")).toHaveAttribute("aria-expanded", "true");
  await expect(panel.getByTestId("download-dc1")).toHaveCount(0);
  await expect(panel.getByTestId("deposit-signup")).toHaveCount(0);
});

test("DC1/DC2 remplis et signés sur le site, puis téléchargés", async ({ browser }) => {
  test.setTimeout(120_000);
  await db.from("pipeline_items").update({ stage: "RESPONSE_PREPARING", guide_done: [] }).eq("opportunity_id", id);
  const page = await newPage(browser, { width: 390, height: 844 });
  await login(page, "acheteur@demo.linkprob2b.test");
  await page.goto(`/dashboard/candidatures/${id}`);
  await page.getByTestId("download-dc1").click();
  const form = page.getByTestId("dc-form");
  await expect(form).toBeVisible();
  for (const [k, v] of [["street", "3 rue du Test"], ["postal_code", "29200"], ["city", "Brest"], ["siret", "123 456 789 00012"], ["email", "contact@test.fr"], ["phone", "01 02 03 04 05"], ["signatory_name", "Jean Test"], ["signatory_role", "Gérant"]])
    await form.getByTestId(`dc-field-${k}`).fill(v);
  await form.getByTestId("dc-next-info").click();
  await form.getByTestId("dc-mode-initials").click();
  await form.getByTestId("dc-initials").fill("J.T.");
  await form.getByTestId("dc-next-sign").click();
  await expect(form.getByTestId("dc-downloads")).toBeVisible();
  // DC1 seul d'abord : pas de forme juridique ni de chiffres demandés
  await expect(form.getByTestId("dc-field-legal_form")).toHaveCount(0);
  const [dl] = await Promise.all([page.waitForEvent("download"), form.getByTestId("dc-word-dc1").click()]);
  expect(dl.suggestedFilename()).toMatch(/^DC1-.*\.doc$/);
  // Puis le DC2, pré-rempli avec le DC1 ; incomplet (chiffre d'affaires, effectifs) : la liste de ce qui manque s'affiche
  await form.getByTestId("dc-go-dc2").click();
  await expect(form.getByTestId("dc-field-street")).toHaveValue("3 rue du Test");
  await form.getByTestId("dc-field-legal_form").fill("SARL");
  await form.getByTestId("dc-next-info").click();
  await form.getByTestId("dc-next-sign").click();
  await expect(form.getByTestId("dc-missing-dc2")).toBeVisible();
  const { data: u } = await db.from("users").select("id").eq("email", "acheteur@demo.linkprob2b.test").single();
  const { data: m } = await db.from("company_members").select("company_id").eq("user_id", u!.id).limit(1).single();
  const { data: saved } = await db.from("company_dc_info").select("street, siret").eq("company_id", m!.company_id).single();
  expect(saved).toEqual({ street: "3 rue du Test", siret: "12345678900012" });
  await db.from("company_dc_info").delete().eq("company_id", m!.company_id);
});
