import { afterAll, describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { admin as typedAdmin, cleanup, company, user } from "./helpers";

const admin = typedAdmin as unknown as SupabaseClient;
afterAll(cleanup);

// Promesse faite par e-mail aux membres pionniers : Pro offert, même sans entreprise, jusqu'au lancement payant (décision du 26/12)
describe("membres pionniers (3 personnes, e-mail du 12/11) : Pro offert attaché à la personne", () => {
  it("Pro même sans entreprise tant que la promesse court ; Gratuit après la date ; jamais attribué automatiquement", async () => {
    const u = await user("pionnier");
    expect((await u.client.rpc("user_plan")).data).toBe("FREE");
    // La récompense automatique reste suspendue : rien n'est accordé tout seul
    expect((await admin.rpc("process_pioneer_rewards", { p_limit: 5 })).data).toMatchObject({ suspendu: true });
    expect((await u.client.rpc("user_plan")).data).toBe("FREE");
    await admin.from("pro_grants").insert({ user_id: u.id, until: new Date(Date.now() + 90 * 86_400_000).toISOString(), reason: "test" });
    expect((await u.client.rpc("user_plan")).data).toBe("PRO");
    await admin.from("pro_grants").update({ until: new Date(Date.now() - 1000).toISOString() }).eq("user_id", u.id);
    expect((await u.client.rpc("user_plan")).data).toBe("FREE");
  });

  it("lancement payant : leur Pro offert s'arrête, les anciennes dates sont sauvegardées, un autre essai n'est pas touché", async () => {
    const KEYS = ["billing.free_launch", "billing.credits_enabled", "billing.card_trial", "billing.launched_at", "founder_offer"];
    const { data: before } = await admin.from("platform_settings").select("*").in("key", KEYS);
    const until = new Date(Date.now() + 47 * 86_400_000).toISOString();
    const [pioneer, alone, other] = await Promise.all([user("pionnier-lancement"), user("pionnier-seul"), user("autre-essai")]);
    const [co, otherCo] = [await company(pioneer.client, "Pionnier lancement"), await company(other.client, "Autre essai")];
    await admin.from("companies").update({ trial_ends_at: until }).in("id", [co, otherCo]);
    await admin.from("pro_grants").insert([pioneer.id, alone.id].map((user_id) => ({ user_id, until, reason: "test" })));
    await admin.from("pioneer_rewards").insert({ user_id: pioneer.id, pro_until: until, applied_company_id: co });
    try {
      for (const u of [pioneer, alone, other]) expect((await u.client.rpc("user_plan")).data).toBe("PRO");
      const { data, error } = await admin.rpc("launch_paid_offer");
      expect(error).toBeNull();
      expect(data.pioneers_ended).toBeGreaterThanOrEqual(2);
      for (const u of [pioneer, alone]) expect((await u.client.rpc("user_plan")).data).toBe("FREE");
      expect((await other.client.rpc("user_plan")).data).toBe("PRO");
      // Retour en arrière possible : les dates promises sont dans le journal
      const { data: log } = await admin.from("audit_logs").select("metadata").eq("action", "billing.pioneers_ended").order("id", { ascending: false }).limit(1).single();
      const saved = (log!.metadata as { grants: { user_id: string; until: string }[]; companies: { company_id: string }[] });
      expect(new Date(saved.grants.find((g) => g.user_id === alone.id)!.until).getTime()).toBe(new Date(until).getTime());
      expect(saved.companies.map((c) => c.company_id)).toContain(co);
      expect(saved.companies.map((c) => c.company_id)).not.toContain(otherCo);
    } finally {
      await admin.from("platform_settings").delete().in("key", KEYS);
      if (before?.length) await admin.from("platform_settings").insert(before);
    }
  });
});
