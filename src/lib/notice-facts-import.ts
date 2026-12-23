import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { BOAMP_ENDPOINT, TED_ENDPOINT } from "@/lib/collect/connectors";
import { boampId, tedId } from "@/lib/tender-brief";
import { boampFacts, tedFacts, TED_FACT_FIELDS, type NoticeFacts } from "@/lib/notice-facts";

type Db = ReturnType<typeof createAdminClient>;
type Row = { opportunity_id: string; facts: NoticeFacts | null; checked_at: string };

async function boampBatch(ids: string[], fetcher: typeof fetch): Promise<Map<string, NoticeFacts | null>> {
  const url = new URL(BOAMP_ENDPOINT);
  url.searchParams.set("where", `idweb in (${ids.map((x) => `"${x}"`).join(",")})`);
  url.searchParams.set("select", "idweb,donnees");
  url.searchParams.set("limit", "100");
  const res = await fetcher(url, { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(40_000) });
  if (!res.ok) throw new Error(`BOAMP HTTP ${res.status}`);
  const data = (await res.json()) as { results?: { idweb: string; donnees: unknown }[] };
  return new Map((data.results ?? []).map((r) => [r.idweb, boampFacts(r.donnees)]));
}

async function tedBatch(ids: string[], fetcher: typeof fetch): Promise<Map<string, NoticeFacts | null>> {
  const res = await fetcher(TED_ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ query: `publication-number IN (${ids.join(" ")})`, fields: TED_FACT_FIELDS, limit: 100, scope: "ALL" }),
    signal: AbortSignal.timeout(40_000),
  });
  if (!res.ok) throw new Error(`TED HTTP ${res.status}`);
  const data = (await res.json()) as { notices?: Record<string, unknown>[] };
  return new Map((data.notices ?? []).map((n) => [String(n["publication-number"]), tedFacts(n)]));
}

/** Lit l'avis officiel des offres ouvertes qui n'ont pas encore leur fiche, 100 à la fois, jusqu'à l'heure limite. */
export async function importNoticeFacts(db: Db = createAdminClient(), { deadline, fetcher = fetch as typeof fetch }: { deadline: number; fetcher?: typeof fetch }) {
  const done = { boamp: 0, ted: 0, vides: 0 };
  for (const source of ["boamp", "ted"] as const) {
    while (Date.now() < deadline) {
      const { data, error } = await db.rpc("opportunities_without_facts", { p_limit: 100, p_source: source });
      if (error) throw error;
      const items = (data ?? []).map((x) => ({ id: x.opportunity_id, ref: source === "boamp" ? boampId(x.original_url) : tedId(x.original_url) }));
      if (!items.length) break;
      const refs = [...new Set(items.map((x) => x.ref).filter((x): x is string => Boolean(x)))];
      const facts = refs.length ? await (source === "boamp" ? boampBatch : tedBatch)(refs, fetcher) : new Map<string, NoticeFacts | null>();
      const now = new Date().toISOString();
      // Avis introuvable ou illisible : noté sans contenu, pour ne pas le redemander sans fin
      const rows: Row[] = items.map((x) => ({ opportunity_id: x.id, facts: (x.ref && facts.get(x.ref)) || null, checked_at: now }));
      const { error: saveError } = await db.from("opportunity_facts").upsert(rows, { onConflict: "opportunity_id" });
      if (saveError) throw saveError;
      done[source] += rows.length;
      done.vides += rows.filter((r) => !r.facts).length;
      if (items.length < 100) break;
    }
  }
  return done;
}
