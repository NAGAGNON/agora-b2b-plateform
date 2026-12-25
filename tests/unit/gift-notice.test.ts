import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
const h = vi.hoisted(() => ({ sent: [] as { to: string; subject: string }[], user: {} as Record<string, unknown>, recipients: ["fondateur@exemple.fr"] }));
vi.mock("@/lib/email/send", () => ({ sendEmail: async (m: { to: string; subject: string }) => (h.sent.push(m), { status: "SENT" }) }));
vi.mock("@/lib/daily-report-email", () => ({ reportRecipients: async () => h.recipients }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (t: string) => ({
      select: () => ({
        eq: () => (t === "gifts" ? Promise.resolve({ count: 2 }) : { maybeSingle: async () => ({ data: t === "users" ? h.user : { name: "Nettoyage Martin", city: "Rennes" } }) }),
      }),
    }),
  }),
}));
import { notifyAdminsOfGift, renderGiftNotice } from "@/lib/gift-notify";

const base = { company: "Martin <Test>", city: "Rennes", person: "Jeanne Martin", email: "jeanne@exemple.fr", phone: null, total: 3, userId: "u1", at: new Date("2026-12-26T09:00:00Z") };

describe("e-mail « un client veut la réduction de Noël »", () => {
  it("dit qui, comment le joindre et ce que cela change", () => {
    const m = renderGiftNotice({ ...base, mode: "KEEP" }, "https://exemple.fr");
    expect(m.subject).toBe("Cadeau de Noël : Martin <Test> veut la réduction");
    expect(m.text).toContain("Contact : Jeanne Martin");
    expect(m.text).toContain("Téléphone : (non renseigné)");
    expect(m.text).toContain("La suivante sera à moitié prix");
    expect(m.text).toContain("Réductions demandées : 3");
    expect(m.text).toContain("https://exemple.fr/admin/activite/u1");
    expect(m.html).toContain("Martin &lt;Test&gt;");
    expect(m.html).not.toContain("<Test>");
    expect(renderGiftNotice({ ...base, mode: "NEW" }, "https://exemple.fr").text).toContain("une première vient d'être lancée");
  });
});

describe("envoi à l'équipe", () => {
  beforeEach(() => {
    h.sent.length = 0;
    h.user = { email: "jeanne@exemple.fr", full_name: "Jeanne Martin", phone: "0601020304", is_internal: false, is_demo: false };
  });
  it("un e-mail au fondateur quand un client active son cadeau", async () => {
    await notifyAdminsOfGift("c1", "u1", "KEEP");
    expect(h.sent.map((m) => [m.to, m.subject])).toEqual([["fondateur@exemple.fr", "Cadeau de Noël : Nettoyage Martin veut la réduction"]]);
  });
  it("rien pour un compte de l'équipe ou de démonstration", async () => {
    h.user.is_internal = true;
    await notifyAdminsOfGift("c1", "u1", "KEEP");
    h.user = { ...h.user, is_internal: false, is_demo: true };
    await notifyAdminsOfGift("c1", "u1", "KEEP");
    expect(h.sent).toEqual([]);
  });
});
