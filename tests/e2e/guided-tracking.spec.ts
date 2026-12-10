import { config } from "dotenv";
import { expect, test } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { RUN, login, newPage } from "./helpers";

config({ path: ".env.local" });
const db = createClient(process.env.SUPABASE_URL!, (process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY)!, { auth: { persistSession: false } });
let companyId = "";
let userId = "";

test.beforeAll(async () => {
  const { data: u } = await db.from("users").select("id").eq("email", "fournisseur@demo.linkprob2b.test").single();
  userId = u!.id;
  const { data: co, error } = await db.from("companies").insert({ name: `E2E ${RUN} Questionnaire`, slug: `e2e-${RUN.toLowerCase()}-questionnaire` }).select("id").single();
  if (error) throw error;
  companyId = co!.id;
  const { data: opps } = await db.from("opportunities").select("id").eq("status", "PUBLISHED").limit(2);
  const t = (m: number) => new Date(Date.now() - m * 60_000).toISOString();
  const rows = [
    { opportunity_id: opps![0].id, pos: 0, total: 6, label: "Extrait Kbis", action: "view", created_at: t(3 * 1440 + 10) },
    { opportunity_id: opps![0].id, pos: 0, total: 6, label: "Extrait Kbis", action: "yes", created_at: t(3 * 1440 + 10 - 1) },
    { opportunity_id: opps![0].id, pos: 1, total: 6, label: "Mémoire technique", action: "view", created_at: t(3 * 1440 + 10 - 2) },
    { opportunity_id: opps![0].id, pos: 1, total: 6, label: "Mémoire technique", action: "no", created_at: t(3 * 1440 + 10 - 3) },
    { opportunity_id: opps![0].id, pos: 1, total: 6, label: "Mémoire technique", action: "later", created_at: t(3 * 1440 + 10 - 4) },
    { opportunity_id: opps![1].id, pos: 3, total: 5, label: "Dépôt du dossier", action: "view", created_at: t(30) },
    { opportunity_id: opps![1].id, pos: 3, total: 5, label: "Dépôt du dossier", action: "deposited", created_at: t(29) },
  ].map((r) => ({ ...r, user_id: userId, company_id: companyId }));
  const { error: e2 } = await db.from("guided_progress").insert(rows);
  if (e2) throw e2;
});

test.afterAll(async () => {
  await db.from("guided_progress").delete().eq("company_id", companyId);
  await db.from("companies").delete().eq("id", companyId);
});

test("administration : suivi du questionnaire « Je postule » (étape atteinte, dernier arrêt, état)", async ({ browser }) => {
  const page = await newPage(browser, { width: 1280, height: 900 });
  await login(page, "admin@demo.linkprob2b.test");
  await page.goto("/admin/candidatures?periode=30j");
  const box = page.getByTestId("guided-tracking");
  await expect(box).toContainText(`E2E ${RUN} Questionnaire`);
  await expect(box).toContainText("Mémoire technique");
  await expect(box).toContainText("Arrêté depuis 3 j");
  await expect(box).toContainText("Dossier déposé");
  await expect(page.getByTestId("guided-daily")).toContainText("Aujourd'hui");
  if (process.env.SHOTS) await box.screenshot({ path: `${process.env.SHOTS}/suivi-questionnaire.png` });
});
