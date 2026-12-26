/** Message aux inscrits inactifs : le bon jour, une seule fois, jamais à une personne revenue ou désinscrite. */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { GET, POST } from "@/app/api/compte/desabonnement/route";
import { COMEBACK, queueComeback } from "@/lib/comeback-send";
import type { ComebackEmail } from "@/lib/email/comeback-template";
import { recipientToken } from "@/lib/outreach/token";
import { admin, cleanup, company, user } from "./helpers";

const DAY = new Date("2027-01-07T08:41:00Z");
const OLD = "2026-11-10T10:00:00Z";
const mails = async (id: string) => (await admin.from("email_outbox").select("subject, payload, template").eq("user_id", id).eq("template", "comeback")).data ?? [];
const age = (id: string, seen: string | null = null) => admin.from("users").update({ created_at: OLD, last_seen_at: seen }).eq("id", id);
const people: Record<string, Awaited<ReturnType<typeof user>>> = {};

beforeAll(async () => {
  for (const k of ["fiche", "rien", "vues", "revenu", "coupe", "veille", "retour"]) people[k] = await user(`retour-${k}`);
  await company(people.fiche!.client, "Absente");
  const waiting = await company(people.retour!.client, "Attendue");
  await admin.from("company_contacts").insert({ company_id: waiting, name: "Prospect", company: "Prospect", email: "p@test.linkprob2b.test", message: "Pouvez-vous me rappeler ?" });
  await admin.from("veille_suppressions").upsert({ email: people.veille!.email.toLowerCase(), reason: "UNSUBSCRIBE" });
  const { data: offer } = await admin.from("opportunities").select("id, sector_slug").eq("status", "PUBLISHED").not("sector_slug", "is", null).limit(1).single();
  await admin.from("analytics_events").insert({ user_id: people.vues!.id, event_name: "view_opportunity", properties: { opportunity_id: offer!.id } });
  for (const [k, u] of Object.entries(people)) await age(u.id, k === "revenu" ? "2027-01-02T10:00:00Z" : k === "rien" ? null : OLD);
  await admin.from("users").update({ notify_email: false }).eq("id", people.coupe!.id);
});
afterAll(async () => {
  await admin.from("veille_suppressions").delete().in("email", [people.veille!.email.toLowerCase(), people.rien!.email.toLowerCase()]);
  await admin.from("email_outbox").delete().eq("template", "comeback");
  await cleanup();
});

describe("message aux inscrits inactifs", () => {
  it("rien avant l'heure ni les autres jours", async () => {
    for (const d of ["2026-12-26T12:00:00Z", "2027-01-07T04:00:00Z", "2027-01-07T18:00:00Z", "2028-01-07T08:41:00Z"]) expect(await queueComeback(new Date(d))).toEqual({ due: false, queued: 0 });
    expect(await mails(people.rien!.id)).toHaveLength(0);
  });

  it("une version par situation, une seule fois, et personne d'autre", async () => {
    const first = await queueComeback(DAY);
    expect(first.queued).toBeGreaterThanOrEqual(3);
    expect(await queueComeback(new Date("2027-01-07T10:00:00Z"))).toEqual({ due: true, queued: 0 });
    for (const [k, kind] of [["fiche", "fiche"], ["vues", "ville"], ["rien", "metier"]] as const) {
      const m = await mails(people[k]!.id);
      expect(m, k).toHaveLength(1);
      expect((m[0]!.payload as unknown as { comeback: ComebackEmail }).comeback.kind, k).toBe(kind);
    }
    for (const k of ["revenu", "coupe", "veille", "retour"]) expect(await mails(people[k]!.id), k).toHaveLength(0);
    expect(COMEBACK.key).toBe("retour-2027-01");
  });

  it("« Ne plus recevoir nos e-mails » : ouvrir le lien ne coupe rien, confirmer coupe tout", async () => {
    const id = people.rien!.id;
    const req = (method: string, t = recipientToken(id)) => new Request(`http://localhost/api/compte/desabonnement?jeton=${t}`, { method });
    const state = async () => (await admin.from("users").select("notify_email").eq("id", id).single()).data!.notify_email;
    expect((await GET(req("GET"))).status).toBe(200);
    expect(await state()).toBe(true);
    expect((await POST(req("POST", "faux.jeton"))).status).toBe(404);
    expect(await state()).toBe(true);
    expect((await POST(req("POST"))).status).toBe(200);
    expect(await state()).toBe(false);
    const { data: v } = await admin.from("veille_preferences").select("frequency").eq("user_id", id).single();
    expect(v!.frequency).toBe("NONE");
    expect((await admin.from("veille_suppressions").select("email").eq("email", people.rien!.email.toLowerCase())).data).toHaveLength(1);
  });
});
