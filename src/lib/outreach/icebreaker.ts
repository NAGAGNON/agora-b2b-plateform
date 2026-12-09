import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";
import type { Db } from "@/lib/outreach/data";
import { fetchText, robotsAllows } from "@/lib/outreach/enrich";
import { logServerError } from "@/lib/errors";

/**
 * Accroche personnalisée (méthode lemlist) : un fait réel sur le destinataire, lu sur la page d'accueil
 * de son site public, qui complète la phrase « J'ai vu sur votre site que … ». Garde-fous :
 *  - robots.txt respecté, aucune page protégée ni contournement ;
 *  - le modèle doit citer l'extrait exact qui prouve le fait : il est vérifié mot pour mot dans la page ;
 *  - tout nombre écrit dans le fait doit figurer dans l'extrait ;
 *  - sans fait précis, pas d'accroche (l'e-mail garde sa phrase habituelle).
 */
const MODEL = "claude-haiku-5-5";

export function pageText(html: string): string {
  return html
    .replace(/<(script|style|noscript|svg|nav|footer)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&#0?39;|&rsquo;|&apos;/g, "'")
    .replace(/&eacute;/g, "é")
    .replace(/&egrave;/g, "è")
    .replace(/&agrave;/g, "à")
    .replace(/&ccedil;/g, "ç")
    .replace(/&[a-z]+;/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const norm = (t: string) =>
  t.toLowerCase().replace(/[’']/g, "'").replace(/\s+/g, " ").trim();

/** Le fait est-il prouvé par l'extrait, lui-même présent dans la page ? */
export function verifiedIcebreaker(
  page: string,
  fact: string | null,
  quote: string | null,
): string | null {
  if (!fact || !quote) return null;
  const f = fact.trim().replace(/[.!]+$/, "");
  if (f.length < 12 || f.length > 160 || quote.trim().length < 15) return null;
  if (!norm(page).includes(norm(quote))) return null;
  const nums = f.match(/\d+/g) ?? [];
  if (nums.some((n) => !quote.includes(n))) return null;
  // Pas de flatterie ni de jugement : un constat
  if (
    /\b(meilleur|leader|excellent|incroyable|impressionn|magnifique|superbe|bravo)/i.test(
      f,
    )
  )
    return null;
  return f.charAt(0).toLowerCase() + f.slice(1);
}

const Out = z.object({
  fact: z.string().nullable(),
  quote: z.string().nullable(),
});

const SYSTEM = `Tu aides une entreprise française à écrire la première phrase d'un e-mail professionnel à une autre entreprise.
On te donne le texte de la page d'accueil du site de l'entreprise destinataire.
Écris "fact" : la fin de la phrase « J'ai vu sur votre site que … », à la 2e personne du pluriel (vous), 6 à 20 mots.
Le fait doit être précis et écrit explicitement sur la page : spécialité, type de clients, zone d'intervention, ancienneté, réalisation, label.
Interdits : flatterie, jugement, supposition, information absente de la page, chiffre absent de la page.
Écris "quote" : l'extrait copié MOT POUR MOT de la page (15 à 200 caractères) qui prouve le fait.
Si la page ne contient aucun fait précis (page vide, page en construction, texte générique), réponds fact = null et quote = null.`;

async function factFor(
  website: string,
): Promise<{ fact: string | null; quote: string | null }> {
  const u = new URL(
    /^https?:\/\//.test(website) ? website : `https://${website}`,
  );
  const robots = await fetchText(
    `${u.origin}/robots.txt`,
    fetch,
    100_000,
  ).catch(() => null);
  if (robots?.status === 200 && !robotsAllows(robots.text, "/"))
    return { fact: null, quote: null };
  const res = await fetchText(u.origin + "/", fetch, 400_000).catch(() => null);
  const page = res?.text ? pageText(res.text) : "";
  if (page.length < 200) return { fact: null, quote: null };
  const client = new Anthropic({ timeout: 25_000, maxRetries: 0 });
  const r = await client.beta.messages.parse({
    model: MODEL,
    max_tokens: 400,
    output_config: { format: betaZodOutputFormat(Out) },
    system: SYSTEM,
    messages: [
      { role: "user", content: `Texte de la page :\n\n${page.slice(0, 6000)}` },
    ],
  });
  const out = r.parsed_output;
  const fact = verifiedIcebreaker(page, out?.fact ?? null, out?.quote ?? null);
  return { fact, quote: fact ? (out?.quote ?? null) : null };
}

/**
 * Prépare l'accroche des entreprises qui vont recevoir un premier e-mail de campagne de visibilité.
 * Une seule lecture par entreprise (résultat enregistré, même vide). Borné en nombre et en temps.
 */
export async function prepareIcebreakers(
  db: Db,
  { limit = 40, deadline = Date.now() + 60_000, concurrency = 6 } = {},
) {
  if (!process.env.ANTHROPIC_API_KEY) return { checked: 0, found: 0 };
  const { data } = await db
    .from("outreach_recipients")
    .select(
      "prospect:outreach_prospects!inner(id, website, icebreaker_checked_at), campaign:outreach_campaigns!inner(kind)",
    )
    .eq("status", "QUEUED")
    .eq("sequence_step", 1)
    .eq("campaign.kind", "BOOST")
    .is("prospect.icebreaker_checked_at", null)
    .not("prospect.website", "is", null)
    .limit(limit);
  const todo = [
    ...new Map((data ?? []).map((r) => [r.prospect.id, r.prospect])).values(),
  ];
  let checked = 0;
  let found = 0;
  const worker = async () => {
    while (todo.length && Date.now() < deadline - 30_000) {
      const p = todo.shift()!;
      let res: { fact: string | null; quote: string | null } = {
        fact: null,
        quote: null,
      };
      try {
        res = await factFor(p.website!);
      } catch (e) {
        logServerError("icebreaker", e);
      }
      await db
        .from("outreach_prospects")
        .update({
          icebreaker: res.fact,
          icebreaker_quote: res.quote,
          icebreaker_checked_at: new Date().toISOString(),
        })
        .eq("id", p.id);
      checked++;
      if (res.fact) found++;
    }
  };
  await Promise.all(Array.from({ length: concurrency }, worker));
  return { checked, found };
}
