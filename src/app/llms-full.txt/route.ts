import { publishedGuides } from "@/content/guides";
import { siteUrl } from "@/lib/seo";

// Texte complet des guides pour les assistants IA (format llms-full.txt) : réponses directement citables, avec leur adresse
export const revalidate = 86400;

export function GET() {
  const base = siteUrl();
  const parts = publishedGuides().map((g) => {
    const body = g.sections
      .map((s) => [`### ${s.heading}`, ...(s.paragraphs ?? []), ...(s.bullets ?? []).map((b) => `- ${b}`)].join("\n"))
      .join("\n\n");
    const table = g.table ? [g.table.head, g.table.head.map(() => "---"), ...g.table.rows].map((r) => `| ${r.join(" | ")} |`).join("\n") + `\n\nInformations vérifiées le ${g.updated}.\n\n` : "";
    const faq = (g.faq ?? []).map((f) => `**${f.question}**\n${f.answer}`).join("\n\n");
    return `## ${g.title}\nSource : ${base}/ressources/${g.slug}\n\n${g.description}\n\n${table}${body}${faq ? `\n\n### Questions fréquentes\n${faq}` : ""}`;
  });
  const text = `# LinkProB2B : guides complets\n\n> Guides en langage simple pour trouver et remporter des marchés publics en France. Version complète de ${base}/llms.txt. Chiffres du jour : ${base}/chiffres-cles\n\n${parts.join("\n\n---\n\n")}\n`;
  return new Response(text, { headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "public, max-age=3600" } });
}
