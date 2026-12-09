import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { pageText, verifiedIcebreaker } from "@/lib/outreach/icebreaker";
import { renderCompanyPresentationEmail } from "@/lib/outreach/email";

const page = pageText(
  "<html><script>x()</script><body><h1>Syndic Cornier</h1><p>Depuis 1998, nous gérons plus de 120 copropriétés à Rennes et en Ille-et-Vilaine.</p></body></html>",
);

describe("accroche personnalisée", () => {
  it("garde un fait prouvé mot pour mot par la page", () => {
    expect(
      verifiedIcebreaker(
        page,
        "Vous gérez plus de 120 copropriétés à Rennes depuis 1998",
        "Depuis 1998, nous gérons plus de 120 copropriétés à Rennes",
      ),
    ).toBe("vous gérez plus de 120 copropriétés à Rennes depuis 1998");
  });
  it("refuse un extrait absent de la page, un chiffre inventé ou de la flatterie", () => {
    expect(
      verifiedIcebreaker(
        page,
        "vous gérez des copropriétés à Rennes",
        "nous gérons 300 immeubles à Rennes",
      ),
    ).toBeNull();
    expect(
      verifiedIcebreaker(
        page,
        "vous gérez plus de 200 copropriétés",
        "nous gérons plus de 120 copropriétés à Rennes",
      ),
    ).toBeNull();
    expect(
      verifiedIcebreaker(
        page,
        "vous êtes le meilleur syndic de Rennes",
        "nous gérons plus de 120 copropriétés à Rennes",
      ),
    ).toBeNull();
    expect(verifiedIcebreaker(page, null, null)).toBeNull();
  });
  it("l'e-mail ouvre sur le fait vérifié", () => {
    const m = renderCompanyPresentationEmail({
      companyName: "CORNIER GESTION",
      recipient: {
        activity: null,
        city: "Rennes",
        icebreaker: "vous gérez plus de 120 copropriétés à Rennes depuis 1998",
      },
      step: 1,
      subject: "s",
      presented: {
        name: "RC Services",
        tagline: null,
        city: "Rennes",
        activities: ["Nettoyage"],
        description: null,
        url: "u",
        sectorSlug: null,
      },
      unsubscribeUrl: "u",
      siteUrl: "u",
      reason: "r",
      dataSource: "d",
      sender: [],
    });
    expect(m.text).toContain(
      "J'ai vu sur votre site que vous gérez plus de 120 copropriétés à Rennes depuis 1998.",
    );
  });
});
