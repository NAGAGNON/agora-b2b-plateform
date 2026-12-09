import "server-only";
import { promises as dns } from "node:dns";

/**
 * Vérification d'une adresse avant l'envoi (comme les outils de prospection) : syntaxe, puis existence d'un
 * serveur de messagerie pour le domaine (MX, ou à défaut une adresse du domaine). Un domaine qui n'existe pas
 * ou ne reçoit pas d'e-mail donnerait un rebond, qui abîme la réputation de l'adresse d'envoi.
 * Une erreur réseau passagère ne bloque jamais l'envoi.
 */
const cache = new Map<string, Promise<boolean>>();
const SYNTAX = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/i;
const NO_RECORD = new Set(["ENOTFOUND", "ENODATA", "ENOTIMP", "EREFUSED_NO"]);

async function domainReceivesMail(domain: string): Promise<boolean> {
  try {
    const mx = await dns.resolveMx(domain);
    return mx.some((r) => r.exchange && r.exchange !== ".");
  } catch (e) {
    const code = (e as { code?: string }).code ?? "";
    if (!NO_RECORD.has(code)) return true;
    try {
      return (await dns.resolve4(domain)).length > 0;
    } catch (e2) {
      return !NO_RECORD.has((e2 as { code?: string }).code ?? "");
    }
  }
}

export async function emailLooksDeliverable(email: string): Promise<{ ok: boolean; reason?: string }> {
  if (!SYNTAX.test(email)) return { ok: false, reason: "Adresse e-mail mal formée" };
  // Tests automatiques et environnements locaux : pas de requête DNS (domaines fictifs)
  if (process.env.VITEST || process.env.CI || process.env.EMAIL_CHECK === "off") return { ok: true };
  const domain = email.split("@")[1]!.toLowerCase();
  if (!cache.has(domain)) cache.set(domain, domainReceivesMail(domain));
  return (await cache.get(domain)!) ? { ok: true } : { ok: false, reason: `Le domaine ${domain} ne reçoit pas d'e-mails` };
}
