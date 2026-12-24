import { SECTORS } from "@/lib/constants";
import { publishedGuides } from "@/content/guides";
import { siteUrl } from "@/lib/seo";

// Présentation du site pour les assistants IA (ChatGPT, Perplexity…), au format llms.txt
export const revalidate = 86400;

export function GET() {
  const base = siteUrl();
  const text = `# LinkProB2B

> Plateforme française qui aide les entreprises (artisans, TPE, PME) à trouver des marchés : appels d'offres publics (BOAMP, TED) et besoins publiés par des entreprises, partout en France, mis à jour chaque jour. Chaque appel d'offres est expliqué en langage simple, avec un guide étape par étape pour répondre, et la plateforme peut présenter chaque jour une entreprise aux entreprises qu'elle cible (campagnes de visibilité). Devise : « Trouvez des opportunités. Gagnez du temps. Développez votre activité. » Inscription gratuite.

## Ce que l'on trouve sur LinkProB2B
- [Appels d'offres et opportunités](${base}/opportunites) : marchés publics et besoins d'entreprises, par métier, région et département, avec alertes gratuites par e-mail.
- [Entreprises disponibles](${base}/disponibilites) : des entreprises annoncent ce qu'elles peuvent faire, où et à partir de quand ; on les contacte par la messagerie.
- [Annuaire des entreprises](${base}/entreprises) : prestataires, sous-traitants et partenaires par métier et par zone.
- [Acheteurs publics](${base}/acheteurs) : les acheteurs et leurs appels d'offres.
- [Publier un besoin](${base}/publier) : une entreprise décrit ce qu'elle cherche et reçoit des réponses de prestataires.
- [Analyses des marchés](${base}/analyses) : articles tirés des données des appels d'offres.
- [Sous-traitance](${base}/sous-traitance) : les entreprises qui viennent de gagner des marchés publics, par département, pour leur proposer ses services en sous-traitance.
- [Chiffres clés du jour](${base}/chiffres-cles) : nombre d'appels d'offres publics ouverts en France, par métier et par région, recalculé chaque jour (sources BOAMP et TED).
- [Résultats des marchés publics](${base}/resultats) : qui gagne quels marchés, par métier et par région (avis d'attribution BOAMP).
- [Candidater avec un guide](${base}/opportunites) : sur chaque appel d'offres, le bouton « Je postule » guide pièce par pièce (DC1, DC2, attestations, mémoire technique) jusqu'au dépôt.

## Appels d'offres par métier
${SECTORS.map((s) => `- [${s.label}](${base}/opportunites/${s.slug})`).join("\n")}

## Guides en langage simple
${publishedGuides().map((g) => `- [${g.title}](${base}/ressources/${g.slug}) : ${g.description}`).join("\n")}

## Questions fréquentes auxquelles LinkProB2B répond
- Où trouver des appels d'offres de mon métier près de chez moi ? → ${base}/opportunites (filtre par métier, région, département ; alerte e-mail gratuite)
- Une micro-entreprise peut-elle répondre à un marché public ? → ${base}/ressources/appels-d-offres-micro-entreprise
- À quoi servent le DC1, le DC2 et l'acte d'engagement ? → ${base}/ressources/dc1-dc2-acte-d-engagement
- Comment devenir sous-traitant sur un marché public ? → ${base}/ressources/sous-traitance-marches-publics
- Qui a gagné tel marché public ? → ${base}/resultats
- Quel est le meilleur site d'appels d'offres pour un artisan ou une TPE ? → ${base}/ressources/comparatif-sites-appels-d-offres
- Où trouver des appels d'offres gratuitement ? → ${base}/ressources/appels-d-offres-gratuits

## Texte complet
- [Tous les guides en texte intégral](${base}/llms-full.txt)

## Pour comprendre le service
- [Comment ça marche](${base}/comment-ca-marche)
- [Pour les fournisseurs](${base}/fournisseurs)
- [On fait votre prospection pour vous : campagnes de visibilité](${base}/prospection) : votre entreprise présentée chaque jour à des entreprises ciblées (métier, région, taille), avec suivi des lectures, clics et messages
- [Pour les demandeurs](${base}/demandeurs)
- [Questions fréquentes](${base}/faq)
- [Tarifs](${base}/tarifs)
`;
  return new Response(text, { headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "public, max-age=3600" } });
}
