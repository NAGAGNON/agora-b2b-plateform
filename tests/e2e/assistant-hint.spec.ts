import { config } from "dotenv";
import { expect, test } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { login } from "./helpers";

config({ path: ".env.local" });
// Le questionnaire guidé s'ouvre par-dessus la candidature : coupé ici (testé dans guided-flow.spec.ts)
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    try {
      window.localStorage.setItem("lp-guided-disabled", "1");
    } catch {}
  });
});
const db = createClient(process.env.SUPABASE_URL!, (process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY)!, { auth: { persistSession: false } });

// Fiche de candidature : petit bouton discret, aucune fenêtre qui s'ouvre toute seule
test("assistant de candidature : petit bouton, aucune invitation automatique", async ({ page }) => {
  await login(page, "fournisseur@demo.linkprob2b.test");
  // Fiche de candidature d'un appel d'offres externe (les besoins publiés sur LinkPro n'en ont pas)
  const { data: ext } = await db.from("opportunities").select("id").eq("origin", "EXTERNAL").eq("is_demo", true).like("external_buyer_name", "%fictif%").limit(1).single();
  await page.goto(`/dashboard/candidatures/${ext!.id}`);
  const fab = page.getByTestId("assistant-fab");
  await expect(fab).toBeVisible();
  const box = await fab.boundingBox();
  expect(box!.width).toBeLessThanOrEqual(48);
  await page.waitForTimeout(3500);
  await expect(page.getByTestId("assistant-panel")).not.toBeInViewport();
  await fab.click();
  await expect(page.getByTestId("assistant-panel")).toBeInViewport();
});

// Après une réponse de l'assistant : bouton qui ramène à l'étape en cours de la candidature
test("assistant de candidature : retour au guide de dépôt après une réponse", async ({ page }) => {
  await login(page, "fournisseur@demo.linkprob2b.test");
  const { data: user } = await db.from("users").select("id").eq("email", "fournisseur@demo.linkprob2b.test").single();
  const { data: item } = await db
    .from("pipeline_items")
    .select("opportunity_id, company_id, opportunities!inner(origin)")
    .eq("stage", "RESPONSE_PREPARING")
    .eq("opportunities.origin", "EXTERNAL")
    .in("company_id", (await db.from("company_members").select("company_id").eq("user_id", user!.id)).data!.map((m) => m.company_id))
    .limit(1)
    .single();
  const { data: q } = await db
    .from("application_questions")
    .insert({ company_id: item!.company_id, opportunity_id: item!.opportunity_id, user_id: user!.id, question: "Quelles pièces dois-je fournir ?", answer: "Le Kbis, l'attestation d'assurance et le mémoire technique." })
    .select("id")
    .single();
  try {
    await page.goto(`/dashboard/candidatures/${item!.opportunity_id}`);
    await page.getByTestId("assistant-fab").click();
    const back = page.getByTestId("assistant-back");
    await expect(back).toBeVisible();
    await expect(back).toContainText("Votre dépôt en 3 étapes");
    await back.getByRole("button", { name: "Retour à ma candidature" }).click();
    await expect(page.getByTestId("assistant-panel")).not.toBeInViewport();
    await expect(page.getByTestId("deposit-panel")).toBeInViewport();
  } finally {
    await db.from("application_questions").delete().eq("id", q!.id);
  }
});
