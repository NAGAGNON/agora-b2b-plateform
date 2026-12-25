import { afterEach, describe, expect, it, vi } from "vitest";
import { invoiceAttachment, invoiceFileName, isStripeFile } from "@/lib/email/invoice-file";

const PDF = "https://pay.stripe.com/invoice/test/pdf";
afterEach(() => vi.unstubAllGlobals());

describe("facture jointe aux e-mails", () => {
  it("nomme le fichier d'après le numéro", () => {
    expect(invoiceFileName("LINK 2027/0001")).toBe("facture-LINK-2027-0001.pdf");
    expect(invoiceFileName(null)).toBe("facture.pdf");
  });
  it("ne lit que les adresses de Stripe", () => {
    expect(isStripeFile(PDF)).toBe(true);
    for (const u of ["http://pay.stripe.com/x", "https://stripe.com.pirate.fr/x", "https://monstripe.com/x", "n'importe quoi", null]) expect(isStripeFile(u)).toBe(false);
  });
  it("joint un vrai PDF", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("%PDF-1.7 contenu")));
    const f = await invoiceAttachment({ number: "A-1", pdf: PDF });
    expect(f).toMatchObject({ filename: "facture-A-1.pdf", contentType: "application/pdf" });
  });
  it("n'empêche jamais l'e-mail de partir", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("<html>")));
    expect(await invoiceAttachment({ number: "A-1", pdf: PDF })).toBeNull();
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("réseau"); }));
    expect(await invoiceAttachment({ number: "A-1", pdf: PDF })).toBeNull();
    expect(await invoiceAttachment(undefined)).toBeNull();
  });
});
