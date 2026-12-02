/** Outreach pour les clients : statuts du suivi et import de contacts (fonctions pures, testées). */
export const CONTACT_STATUSES = [
  { key: "A_CONTACTER", label: "À contacter", tone: "bg-slate-100 text-slate-700" },
  { key: "CONTACTE", label: "Contacté", tone: "bg-sky text-navy" },
  { key: "A_REPONDU", label: "A répondu", tone: "bg-violet-100 text-violet-800" },
  { key: "INTERESSE", label: "Intéressé", tone: "bg-teal-50 text-teal-800" },
  { key: "CLIENT", label: "Client", tone: "bg-emerald-100 text-emerald-800" },
  { key: "PERDU", label: "Pas intéressé", tone: "bg-rose-50 text-rose-700" },
] as const;
export type ContactStatus = (typeof CONTACT_STATUSES)[number]["key"];
export const isStatus = (s: string): s is ContactStatus => CONTACT_STATUSES.some((x) => x.key === s);

export type ParsedContact = { name: string | null; email: string | null; phone: string | null; organization: string | null; city: string | null };

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const norm = (h: string) => h.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
const FIELDS: Record<keyof ParsedContact, string[]> = {
  name: ["nom", "name", "contact", "nom du contact", "prenom nom"],
  email: ["email", "e-mail", "mail", "adresse e-mail", "adresse email", "courriel"],
  phone: ["telephone", "tel", "phone", "portable", "mobile"],
  organization: ["entreprise", "societe", "organisation", "company", "raison sociale", "client"],
  city: ["ville", "city", "commune"],
};

/**
 * Lit un fichier CSV (séparateur ; ou ,) exporté d'Excel ou de Google Sheets. La 1re ligne doit
 * contenir les en-têtes (Nom, E-mail, Téléphone, Entreprise, Ville). E-mails invalides et doublons écartés.
 */
export function parseContactsCsv(text: string, max = 2000): { contacts: ParsedContact[]; skipped: number } {
  const lines = text.replace(/^﻿/, "").split(/\r?\n/).filter((l) => l.trim());
  if (lines.length < 2) return { contacts: [], skipped: 0 };
  const sep = (lines[0].match(/;/g) ?? []).length >= (lines[0].match(/,/g) ?? []).length ? ";" : ",";
  const split = (l: string) => {
    const out: string[] = [];
    let cur = "", q = false;
    for (let i = 0; i < l.length; i++) {
      const c = l[i];
      if (c === '"') {
        if (q && l[i + 1] === '"') { cur += '"'; i++; } else q = !q;
      } else if (c === sep && !q) { out.push(cur); cur = ""; } else cur += c;
    }
    out.push(cur);
    return out.map((x) => x.trim());
  };
  const head = split(lines[0]).map(norm);
  const idx = Object.fromEntries(
    (Object.keys(FIELDS) as (keyof ParsedContact)[]).map((k) => [k, head.findIndex((h) => FIELDS[k].includes(h))]),
  ) as Record<keyof ParsedContact, number>;
  const seen = new Set<string>();
  const contacts: ParsedContact[] = [];
  let skipped = 0;
  for (const l of lines.slice(1)) {
    const cells = split(l);
    const get = (k: keyof ParsedContact) => (idx[k] >= 0 ? (cells[idx[k]] ?? "").slice(0, 200) || null : null);
    const c: ParsedContact = { name: get("name"), email: get("email")?.toLowerCase() ?? null, phone: get("phone"), organization: get("organization"), city: get("city") };
    if (c.email && !EMAIL.test(c.email)) c.email = null;
    if (!c.name && !c.email && !c.organization && !c.phone) { skipped++; continue; }
    if (c.email) {
      if (seen.has(c.email)) { skipped++; continue; }
      seen.add(c.email);
    }
    contacts.push(c);
    if (contacts.length >= max) break;
  }
  return { contacts, skipped };
}
