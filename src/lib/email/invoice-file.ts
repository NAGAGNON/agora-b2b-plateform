import "server-only";
import type { EmailAttachment } from "@/lib/email/send";

export type InvoiceRef = { number?: string | null; pdf?: string | null };

const MAX_BYTES = 5 * 1024 * 1024;

/** Nom du fichier joint : « facture-LINK-0001.pdf », sans caractère gênant. */
export function invoiceFileName(number: string | null | undefined): string {
  const clean = (number ?? "").replace(/[^A-Za-z0-9-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);
  return clean ? `facture-${clean}.pdf` : "facture.pdf";
}

/** Seules les adresses https de Stripe sont lues. */
export function isStripeFile(url: string | null | undefined): url is string {
  if (!url) return false;
  try {
    const u = new URL(url);
    return u.protocol === "https:" && (u.hostname === "stripe.com" || u.hostname.endsWith(".stripe.com"));
  } catch {
    return false;
  }
}

/**
 * Récupère la facture PDF pour la joindre à l'e-mail. En cas d'échec, renvoie null :
 * l'e-mail part quand même, la facture restant disponible dans « Mon abonnement ».
 */
export async function invoiceAttachment(ref: InvoiceRef | undefined): Promise<EmailAttachment | null> {
  if (!isStripeFile(ref?.pdf)) return null;
  try {
    const res = await fetch(ref.pdf, { signal: AbortSignal.timeout(12_000) });
    if (!res.ok) return null;
    const content = Buffer.from(await res.arrayBuffer());
    if (content.length > MAX_BYTES || content.subarray(0, 5).toString("latin1") !== "%PDF-") return null;
    return { filename: invoiceFileName(ref.number), content, contentType: "application/pdf" };
  } catch {
    return null;
  }
}
