import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { callScript, phoneIn, replyMailto, returnTitle, shortActivity, telHref } from "@/lib/campaign-returns-text";
import { prettyCity } from "@/lib/outreach/names";
import { classifyReply, isAutoReplyMessage } from "@/lib/outreach/replies";

describe("retours de campagne", () => {
  it("numéro trouvé même en signature, jamais un SIRET ni un code postal", () => {
    expect(phoneIn("Oui pourquoi pas. Bonne journée, Alix MARTIN 0600000020 SOLEIL")).toBe("06 00 00 00 20");
    expect(phoneIn("Tél. +33 (0)1 00 00 00 21")).toBe("01 00 00 00 21");
    expect(phoneIn("SIRET 012 345 678 00012, 35000 Rennes")).toBeNull();
    expect(phoneIn("Référence 10600000020")).toBeNull();
    expect(telHref("06 00 00 00 20")).toBe("tel:0600000020");
  });
  it("titre et phrase d'appel selon le retour", () => {
    expect(returnTitle({ kind: "REPLY", who: "Soleil", phone: "06 00 00 00 20" })).toBe("Soleil attend votre appel");
    expect(returnTitle({ kind: "REPLY", who: "Soleil", phone: null })).toBe("Soleil souhaite échanger avec vous");
    expect(returnTitle({ kind: "QUESTION", who: "Soleil", phone: null })).toContain("question");
    expect(callScript("INTRO", "Cleansy")).toContain("Bonjour, Cleansy.");
    const m = replyMailto({ kind: "QUESTION", email: "a@b.fr" }, "Atlas & Co", "Sam");
    expect(m).toMatch(/^mailto:a@b\.fr\?subject=Atlas%20%26%20Co/);
    expect(decodeURIComponent(m)).toContain("Merci pour votre question.");
  });
  it("répondeur sans en-tête standard : pas un retour", () => {
    expect(isAutoReplyMessage("Pour toute demande concernant vos dossiers, écrivez-nous.", { "x-autorespond": "Nettoyage à Besançon" })).toBe(true);
    expect(isAutoReplyMessage("Pour toute demande concernant vos dossiers, écrivez-nous.", { precedence: "auto_reply" })).toBe(true);
    expect(isAutoReplyMessage("Oui, appelez-moi.", { precedence: "bulk" })).toBe(false);
    expect(classifyReply("Oui pourquoi pas.")).toBe("POSITIVE");
  });
  it("code postal jamais écrit comme une ville", () => {
    expect(prettyCity("93420")).toBe("");
    expect(prettyCity("26000 Valence")).toBe("Valence");
    expect(prettyCity("Pusignan - 69330")).toBe("Pusignan");
    expect(prettyCity("Chamonix mont blanc (74400)")).toBe("Chamonix mont blanc");
    expect(prettyCity("SAINT-ETIENNE")).toBe("Saint-Etienne");
  });
  it("métier court et lisible, même pour une longue liste de qualifications", () => {
    expect(shortActivity("Qualification RGE : Poêle ou insert bois")).toBe("Poêle ou insert bois");
    expect(shortActivity("Qualification RGE : Isolation des combles perdus ; Fenêtres, volets ; Pompe à chaleur")).toBe("Isolation des combles perdus, fenêtres, volets");
    expect(shortActivity("Travaux d'installation électrique")).toBe("Travaux d'installation électrique");
    expect(shortActivity("a ".repeat(80))!.length).toBeLessThanOrEqual(90);
    expect(shortActivity(null)).toBeNull();
  });
});
