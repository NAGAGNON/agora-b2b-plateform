import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { logServerError } from "@/lib/errors";

/**
 * Assistant de recherche des opportunités (aucune mention d'IA sur le site, choix du propriétaire) : comprend ce que la personne
 * cherche malgré les fautes, les abréviations ou un vocabulaire différent de celui des acheteurs, et propose
 * les mots réellement employés dans les avis de marché (« référencement » → « SEO », « site internet »).
 * Les résultats viennent toujours de la vraie base : l'IA ne propose que des mots à chercher.
 */
const MODEL = "claude-haiku-5-5";

export const normQuery = (q: string) =>
  q
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9 ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120);

const Out = z.object({
  understood: z
    .string()
    .describe(
      "Ce que la personne cherche, en 2 à 6 mots, orthographe corrigée",
    ),
  terms: z
    .array(z.string())
    .describe(
      "3 à 6 recherches courtes (1 à 3 mots) à essayer, du plus précis au plus large",
    ),
});

const SYSTEM = `Tu es l'assistant de recherche d'une plateforme française d'appels d'offres et de marchés publics et privés (B2B).
Un professionnel a tapé une recherche, parfois avec des fautes, des abréviations, du langage parlé ou un mot que les acheteurs n'emploient pas.
1. "understood" : ce qu'il cherche, en 2 à 6 mots, orthographe corrigée.
2. "terms" : 3 à 6 recherches courtes (1 à 3 mots chacune) avec les mots qu'un ACHETEUR écrirait dans le titre d'un avis de marché pour ce besoin : terme corrigé, synonymes, terme technique, catégorie plus large.
Exemples : « referencemen » → understood « référencement de site internet », terms ["référencement", "SEO", "site internet", "communication digitale", "marketing"].
« netoyage bureau » → ["nettoyage", "nettoyage de locaux", "entretien des locaux", "propreté"].
« plombri » → ["plomberie", "chauffage", "sanitaire", "CVC"].
N'invente pas de nom d'entreprise ni de lieu. Pas de mot vide. Français uniquement.`;

export async function interpretQuery(
  q: string,
): Promise<{ understood: string; terms: string[] } | null> {
  const key = normQuery(q);
  if (key.length < 2 || !process.env.ANTHROPIC_API_KEY) return null;
  const db = createAdminClient();
  const { data: hit } = await db
    .from("search_interpretations")
    .select("terms, understood")
    .eq("query_norm", key)
    .maybeSingle();
  if (hit)
    return hit.terms.length
      ? { understood: hit.understood ?? q, terms: hit.terms }
      : null;
  try {
    const client = new Anthropic({ timeout: 6_000, maxRetries: 0 });
    const r = await client.beta.messages.parse({
      model: MODEL,
      max_tokens: 800,
      output_config: { format: betaZodOutputFormat(Out) },
      system: SYSTEM,
      messages: [
        { role: "user", content: `Recherche tapée : « ${q.slice(0, 120)} »` },
      ],
    });
    const out = r.parsed_output;
    const terms = [
      ...new Set(
        (out?.terms ?? [])
          .map((t) => t.trim())
          .filter(
            (t) => t.length >= 2 && t.length <= 40 && normQuery(t) !== key,
          ),
      ),
    ].slice(0, 6);
    await db
      .from("search_interpretations")
      .upsert({
        query_norm: key,
        terms,
        understood: out?.understood?.slice(0, 80) ?? null,
      });
    return terms.length ? { understood: out?.understood ?? q, terms } : null;
  } catch (e) {
    logServerError("search ai", e);
    return null;
  }
}
