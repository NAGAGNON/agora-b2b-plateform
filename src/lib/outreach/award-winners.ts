import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { mapApiCompany, DISCOVERY_SOURCE } from "@/lib/outreach/discovery";
import { nameMatches } from "@/lib/company-verify";
import { logServerError } from "@/lib/errors";

type Db = SupabaseClient<Database>;
const API = "https://recherche-entreprises.api.gouv.fr/search";
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Relie les titulaires de marchés publics (avis d'attribution) à leur fiche officielle SIRENE (API publique
 * « Recherche d'entreprises », sans clé) puis à la base de prospection, où la recherche habituelle trouve
 * l'adresse e-mail publique sur leur site. Seul un nom officiel qui correspond, dans le département du
 * marché, est retenu : jamais d'association devinée.
 */
export async function resolveAwardWinners(db: Db, { deadline = Date.now() + 40_000, limit = 60, fetchImpl = fetch }: { deadline?: number; limit?: number; fetchImpl?: typeof fetch } = {}) {
  const res = { checked: 0, found: 0, not_found: 0, errors: 0 };
  const { data: todo, error } = await db.rpc("award_winners_to_resolve", { p_limit: limit });
  if (error) throw error;
  for (const w of todo ?? []) {
    if (Date.now() > deadline) break;
    res.checked++;
    try {
      const url = `${API}?q=${encodeURIComponent(w.name)}${w.department_code ? `&departement=${encodeURIComponent(w.department_code)}` : ""}&etat_administratif=A&per_page=5`;
      const r = await fetchImpl(url, { headers: { Accept: "application/json", "User-Agent": "LinkProB2B-Outreach/1.0 (+https://www.linkprob2b.com)" }, signal: AbortSignal.timeout(12_000) });
      if (r.status === 429) {
        await wait(1500);
        res.errors++;
        continue;
      }
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const body = (await r.json()) as { results?: Parameters<typeof mapApiCompany>[0][] };
      const hit = (body.results ?? []).find((c) => nameMatches(w.name, [c.nom_raison_sociale, c.nom_complet, c.sigle]));
      const company = hit ? mapApiCompany(hit, w.department_code ?? undefined) ?? mapApiCompany(hit) : null;
      let prospectId: string | null = null;
      if (company) {
        const { alt_names, ...rest } = company;
        await db
          .from("outreach_prospects")
          .upsert({ ...rest, alt_names, source: `${DISCOVERY_SOURCE} — titulaire de marchés publics (avis d'attribution BOAMP)`, public_awards_count: Number(w.wins) }, { onConflict: "siren", ignoreDuplicates: true });
        const { data: p } = await db.from("outreach_prospects").select("id").eq("siren", company.siren).maybeSingle();
        prospectId = p?.id ?? null;
      }
      await db.from("award_winner_links").upsert({ winner_key: w.winner_key, department_code: w.department_code, prospect_id: prospectId, status: prospectId ? "FOUND" : "NOT_FOUND", checked_at: new Date().toISOString() });
      if (prospectId) res.found++;
      else res.not_found++;
      await wait(200); // limite de l'API : 7 requêtes par seconde
    } catch (e) {
      res.errors++;
      logServerError(`award winner ${w.winner_key}`, e);
      await db.from("award_winner_links").upsert({ winner_key: w.winner_key, department_code: w.department_code, status: "ERROR", checked_at: new Date().toISOString() });
    }
  }
  return res;
}
