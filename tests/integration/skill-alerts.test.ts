/**
 * Alertes par compétences : mots du métier sans tenir compte des accents ; un mot seul doit figurer
 * dans l'intitulé ; le secteur choisi n'est pas exigé quand l'alerte a des mots de compétence.
 */
import { afterAll, describe, expect, it } from "vitest";
import { ensureCompanyDepartment, sharpenAlerts } from "@/lib/starter-alert";
import { admin, cleanup, RUN, user } from "./helpers";

afterAll(async () => {
  await cleanup();
});

const offer = (title: string, description: string, sector: string) =>
  admin
    .from("opportunities")
    .insert({ type: "PUBLIC_TENDER", origin: "EXTERNAL", status: "PUBLISHED", visibility: "PUBLIC", title: `IT ${RUN} ${title}`, description, sector_slug: sector, department_code: "75", region: "Île-de-France", response_deadline: new Date(Date.now() + 20 * 86_400_000).toISOString(), published_at: new Date().toISOString() })
    .select("id")
    .single();

describe("alertes par compétences", () => {
  it("graphisme : charte graphique retenue, offre d'un autre métier écartée", async () => {
    const u = await user("skill-alert");
    const graph = (await offer("Création d'une charte graphique et d'un logo", "Identité visuelle de la commune.", "communication-evenementiel")).data!;
    const other = (await offer("Travaux de voirie", "Réfection de chaussée ; mise en page du dossier non demandée.", "travaux-btp")).data!;
    const vr = (await offer("Production de modules pédagogiques en réalité virtuelle", "Modules immersifs de formation pour les agents.", "formation")).data!;
    const derat = (await offer("Contrat 2D – 3D dératisation", "Lutte contre les nuisibles.", "nettoyage-proprete")).data!;
    const { data: a, error } = await admin
      .from("alerts")
      .insert({ user_id: u.id, name: "Graphisme", sector_slug: "communication-evenementiel", match_terms: ["graphisme", "charte graphique", "identite visuelle", "mise en page"] })
      .select("id")
      .single();
    expect(error).toBeNull();
    const { data: b } = await admin.from("alerts").insert({ user_id: u.id, name: "VR", match_terms: ["realite virtuelle", "unity", "immersif"] }).select("id").single();
    const match = async (o: string, alert: string) => (await admin.rpc("opportunity_matches_alert", { p_opportunity_id: o, p_alert_id: alert })).data;
    expect(await match(graph.id, a!.id)).toBe(true);
    // « mise en page » seulement dans le descriptif d'une offre d'un autre secteur : écartée
    expect(await match(other.id, a!.id)).toBe(false);
    expect(await match(vr.id, b!.id)).toBe(true);
    expect(await match(derat.id, b!.id)).toBe(false);
  });
});

describe("alertes d'un département peu actif", () => {
  it("ne sont plus élargies à la région : le client reçoit seulement son département", async () => {
    const u = await user("widen-alert");
    const { data: o } = await admin
      .from("opportunities")
      .insert({ type: "PUBLIC_TENDER", origin: "EXTERNAL", status: "PUBLISHED", visibility: "PUBLIC", title: `IT ${RUN} Étude de structure 34`, description: "Mission d'ingénierie : étude de structure et note de calcul.", sector_slug: "ingenierie-etudes", department_code: "34", region: "Occitanie", response_deadline: new Date(Date.now() + 20 * 86_400_000).toISOString(), published_at: new Date().toISOString() })
      .select("id")
      .single();
    const { data: a } = await admin
      .from("alerts")
      .insert({ user_id: u.id, name: "Ingénierie — Lozère", sector_slug: "ingenierie-etudes", department_code: "48", created_at: new Date(Date.now() - 2 * 3_600_000).toISOString() })
      .select("id")
      .single();
    expect((await admin.rpc("widen_sparse_alerts")).data).toBe(0);
    const { data: after } = await admin.from("alerts").select("widen_region, name").eq("id", a!.id).single();
    expect(after).toEqual({ widen_region: null, name: "Ingénierie — Lozère" });
    expect((await admin.rpc("opportunity_matches_alert", { p_opportunity_id: o!.id, p_alert_id: a!.id })).data).toBe(false);
  });
});

describe("alertes : le métier d'abord", () => {
  it("une expression générale ne ramène pas d'offres d'un autre métier", async () => {
    const u = await user("trade-alert");
    const word = `zorgon ${RUN.replace(/[^a-z]/g, "x")}`;
    const { data: a } = await admin.from("alerts").insert({ user_id: u.id, name: "Études", sector_slug: "ingenierie-etudes", match_terms: ["assistance technique", word] }).select("id").single();
    const same = (await offer("Assistance technique à la réhabilitation du pont", "Mission d'études et de conseil technique.", "ingenierie-etudes")).data!;
    const food = (await offer("Assistance technique pour la restauration scolaire", "Fourniture de denrées alimentaires.", "restauration-alimentation")).data!;
    // Expression courante dans l'électricité (3 sur 7) et le BTP (3 sur 7), rare dans l'alimentation (1 sur 7)
    const elec = [];
    for (let i = 0; i < 3; i++) {
      elec.push((await offer(`Lot ${i} ${word}`, "Travaux du lot décrits au cahier des charges.", "electricite-automatisme")).data!);
      await offer(`Chantier ${i} ${word}`, "Travaux du lot décrits au cahier des charges.", "travaux-btp");
    }
    const rare = (await offer(`Repas ${word}`, "Fourniture de denrées alimentaires.", "restauration-alimentation")).data!;
    expect((await admin.rpc("refresh_term_trades")).error).toBeNull();
    const match = async (o: string) => (await admin.rpc("opportunity_matches_alert", { p_opportunity_id: o, p_alert_id: a!.id })).data;
    expect(await match(same.id)).toBe(true);
    expect(await match(food.id)).toBe(false);
    expect(await match(elec[0]!.id)).toBe(true);
    expect(await match(rare.id)).toBe(false);
  });

  it("le résumé garde les 8 meilleures offres, le département de l'entreprise en premier", async () => {
    const u = await user("rank-alert");
    const { data: companyId } = await u.client.rpc("create_company", { p_name: `IT ${RUN} Bégard Propreté`, p_kind: "BOTH", p_city: "Bégard", p_postal_code: "22140", p_sectors: ["nettoyage-proprete"], p_skills: ["Zorglage"] });
    // Petite commune absente du référentiel des villes : département retrouvé d'après le code postal
    expect(await ensureCompanyDepartment(companyId as string)).toBe("22");
    const { data: a } = await admin.from("alerts").insert({ user_id: u.id, name: "Zorglage", sector_slug: "nettoyage-proprete", match_terms: ["zorglage"], created_at: new Date(Date.now() - 3_600_000).toISOString() }).select("id").single();
    const mine = (await offer("Zorglage des écoles", "Marché de services pour la commune.", "nettoyage-proprete")).data!;
    await admin.from("opportunities").update({ department_code: "22", region: "Bretagne", published_at: new Date(Date.now() - 1_800_000).toISOString() }).eq("id", mine.id);
    for (let i = 0; i < 9; i++) await offer(`Zorglage ${i}`, "Marché de services pour la commune.", "nettoyage-proprete");
    const { data } = await admin.rpc("alert_digest_matches", { p_alert_id: a!.id, p_since: new Date(Date.now() - 3_600_000).toISOString() });
    expect(data).toHaveLength(8);
    expect(data![0]).toMatchObject({ id: mine.id, total: 10 });
    // Alerte créée par nous sans zone : elle prend le département, sauf si l'entreprise travaille dans toute la France
    await sharpenAlerts(u.id, { sectors: ["nettoyage-proprete"], skills: ["Zorglage"], department: "22", zone: "France entière" });
    const zone = async () => (await admin.from("alerts").select("name, department_code").eq("id", a!.id).single()).data;
    expect((await zone())!.department_code).toBeNull();
    await sharpenAlerts(u.id, { sectors: ["nettoyage-proprete"], skills: ["Zorglage"], department: "22" });
    expect(await zone()).toEqual({ name: "Zorglage — Côtes-d'Armor", department_code: "22" });
  });

  it("alerte « toute la France » : pas d'offres d'outre-mer pour une entreprise de métropole", async () => {
    const u = await user("outremer-alert");
    const { data: companyId } = await u.client.rpc("create_company", { p_name: `IT ${RUN} Alsace Zinguage`, p_kind: "BOTH", p_city: "Strasbourg", p_postal_code: "67000", p_sectors: ["nettoyage-proprete"], p_skills: ["Zinzolage"] });
    await admin.from("companies").update({ department_code: "67" }).eq("id", companyId as string);
    const { data: a } = await admin.from("alerts").insert({ user_id: u.id, name: "Zinzolage — toute la France", sector_slug: "nettoyage-proprete", match_terms: ["zinzolage"] }).select("id").single();
    const paris = (await offer("Zinzolage à Paris", "Marché de services pour la commune.", "nettoyage-proprete")).data!;
    const reunion = (await offer("Zinzolage à Saint-Denis", "Marché de services pour la commune.", "nettoyage-proprete")).data!;
    await admin.from("opportunities").update({ department_code: "974", region: "La Réunion" }).eq("id", reunion.id);
    const ids = async () => ((await admin.rpc("alert_digest_matches", { p_alert_id: a!.id, p_since: new Date(Date.now() - 3_600_000).toISOString() })).data ?? []).map((o) => o.id);
    expect(await ids()).toEqual([paris.id]);
    // Une entreprise de La Réunion, elle, reçoit les deux
    await admin.from("companies").update({ department_code: "974" }).eq("id", companyId as string);
    expect((await ids()).sort()).toEqual([paris.id, reunion.id].sort());
  });
});
