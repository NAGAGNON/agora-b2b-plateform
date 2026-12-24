import { publishedGuides, type Guide } from "@/content/guides";
import { GUIDE_VISUALS } from "@/content/guide-visuals";
import type { ArticleCardData } from "@/components/article/blocks";

export function guideCard(g: Guide, withText = false): ArticleCardData {
  const v = GUIDE_VISUALS[g.slug];
  return { href: `/ressources/${g.slug}`, title: g.title, image: v.image, tag: v.category, ...(withText ? { text: g.description } : {}) };
}

/** Trois guides à lire ensuite : ceux cités par l'article, puis ceux de la même rubrique, puis les autres. */
export function nextGuides(g: Guide): ArticleCardData[] {
  const cited = (g.related ?? []).map((r) => r.href.replace("/ressources/", ""));
  const category = GUIDE_VISUALS[g.slug].category;
  const rank = (x: Guide) => (cited.includes(x.slug) ? 0 : GUIDE_VISUALS[x.slug].category === category ? 1 : 2);
  return publishedGuides()
    .filter((x) => x.slug !== g.slug)
    .map((x, i) => ({ x, i }))
    .sort((a, b) => rank(a.x) - rank(b.x) || a.i - b.i)
    .slice(0, 3)
    .map(({ x }) => guideCard(x));
}
