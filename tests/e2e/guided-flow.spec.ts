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
      title: `E2E ${RUN} Questionnaire guidé`, summary: "Entretien des espaces verts.", description: "Marché d'entretien des espaces verts de la commune.",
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


test("Questionnaire guidé : une question à la fois, « Non » propose une solution, on garde tout en partant", async ({ browser }) => {
  test.setTimeout(120_000);
  const page = await newPage(browser);
  await login(page, "acheteur@demo.linkprob2b.test");
  await page.goto(`/dashboard/candidatures/${id}?guide=1`);
  const flow = page.getByTestId("guided-flow");
  await expect(flow).toBeVisible({ timeout: 30_000 });
  await expect(flow.getByTestId("guided-count")).toContainText("Question 1 sur");
  await expect(flow.getByTestId("guided-tip")).toBeVisible();
  // DC1 : le formulaire pré-rempli est proposé dès la question, sans attendre un « Non »
  await expect(flow.getByTestId("guided-prefilled")).toContainText("DC1 est déjà pré-rempli");
  // « Oui » : la pièce est cochée et on passe à la question suivante
  await flow.getByTestId("guided-yes").click();
  await expect(flow.getByTestId("guided-count")).toContainText("Question 2 sur");
  // « Non » : une solution s'affiche, et on peut passer
  await flow.getByTestId("guided-no").click();
  await expect(flow.getByTestId("guided-no-doc")).toBeVisible();
  await flow.getByTestId("guided-skip").click();
  await expect(flow.getByTestId("guided-count")).toContainText("Question 3 sur");
  // Partir : message rassurant, puis la page complète
  await flow.getByTestId("guided-later").click();
  await expect(flow.getByTestId("guided-leave")).toContainText("on garde tout pour vous");
  await flow.getByTestId("guided-see-all").click();
  await expect(flow).toHaveCount(0);
  await expect(page.getByTestId("guided-resume")).toBeVisible();
  // La première pièce est enregistrée sur le compte
  await expect.poll(async () => (await db.from("pipeline_items").select("docs_done").eq("opportunity_id", id).single()).data?.docs_done ?? []).toContain(20);
  // Reprise : on revient à la question où l'on s'était arrêté
  await page.getByTestId("guided-resume").click();
  await expect(flow.getByTestId("guided-count")).toContainText("Question 3 sur");
});
