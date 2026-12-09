import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { isAutoReply, isNegativeReply, replyExcerpt, senderAddress } from "@/lib/outreach/replies";
import { abWinner } from "@/lib/visibility-send";

describe("méthode lemlist", () => {
  it("reconnaît les réponses automatiques (elles n'arrêtent pas la séquence)", () => {
    expect(isAutoReply("Réponse automatique : RC Services")).toBe(true);
    expect(isAutoReply("Automatic reply: Nettoyage à Rennes")).toBe(true);
    expect(isAutoReply("Absence du bureau")).toBe(true);
    expect(isAutoReply("Re: Nettoyage à Rennes")).toBe(false);
  });
  it("lit l'adresse de l'expéditeur", () => {
    expect(senderAddress("Christelle <Christelle@Menuiserie.fr>")).toBe("christelle@menuiserie.fr");
    expect(senderAddress("a@b.fr")).toBe("a@b.fr");
  });
  it("test A/B : une gagnante seulement avec assez d'envois et un écart net", () => {
    expect(abWinner({ 1: { n: 100, ok: 20 }, 2: { n: 100, ok: 2 } })).toBeNull();
    expect(abWinner({ 1: { n: 200, ok: 20 }, 2: { n: 200, ok: 19 } })).toBeNull();
    expect(abWinner({ 1: { n: 200, ok: 10 }, 2: { n: 200, ok: 20 } })).toBe(2);
  });
  it("distingue un refus d'une réponse intéressée", () => {
    expect(isNegativeReply("Non merci, pas intéressé")).toBe(true);
    expect(isNegativeReply("Merci de ne plus me contacter")).toBe(true);
    expect(isNegativeReply("Stop")).toBe(true);
    expect(isNegativeReply("Oui, ça m'intéresse, rappelez-moi")).toBe(false);
    expect(isNegativeReply("Pouvez-vous m'envoyer un devis ?")).toBe(false);
  });
  it("garde la réponse sans le message cité", () => {
    expect(replyExcerpt("Oui volontiers\n\nLe lun. 7 déc. 2026, RC Services a écrit :\n> Bonjour")).toBe("Oui volontiers");
  });
});
