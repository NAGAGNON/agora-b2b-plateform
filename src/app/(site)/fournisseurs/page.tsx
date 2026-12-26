import Link from "next/link";
import { BellRing, Building2, CalendarCheck, Handshake, KanbanSquare, Newspaper, Search, Sparkles } from "lucide-react";
import { PageHero } from "@/components/layout/page-hero";
import { CardGrid, CheckList, CtaBand, Section } from "@/components/page-blocks";
import { ButtonLink } from "@/components/ui/button";
import { pageMetadata } from "@/lib/seo";

export const metadata = pageMetadata({
  title: "Fournisseurs : trouvez des appels d'offres et des clients",
  description: "Repérez les besoins des entreprises de votre secteur et de votre zone, répondez et suivez vos opportunités.",
  path: "/fournisseurs",
});

const LINK = "font-semibold text-teal-700 underline underline-offset-2";

export default function SuppliersPage() {
  return (
    <>
      <PageHero eyebrow="Fournisseurs et prestataires" image="/images/secteurs/industrie.webp" title="Pour les fournisseurs" intro="Repérez les besoins des entreprises de votre secteur, répondez au bon moment et suivez vos opportunités.">
        <div className="flex flex-wrap gap-3">
          <ButtonLink href="/inscription" size="lg">Créer mon compte fournisseur</ButtonLink>
          <ButtonLink href="/opportunites" size="lg" variant="outline">Voir les opportunités</ButtonLink>
        </div>
      </PageHero>
      <Section id="possibilites" title="Ce que vous pouvez faire">
        <CardGrid
          cols={4}
          items={[
            { icon: Search, title: "Chercher", text: "Des opportunités par mots-clés, secteur, ville et rayon, type et date limite." },
            { icon: Newspaper, title: "Suivre les nouveautés", text: "Chaque jour, les nouveaux appels d'offres et besoins d'entreprises, partout en France." },
            { icon: BellRing, title: "Être alerté", text: "Créez des alertes, enregistrez vos recherches et vos favoris." },
            { icon: Sparkles, title: "Être conseillé", text: "Des recommandations expliquées : secteur, région, département, compétences communes." },
            { icon: Building2, title: "Vous présenter", text: "Secteurs, compétences, zone d'intervention et certifications de votre entreprise." },
            { icon: CalendarCheck, title: "Annoncer vos disponibilités", text: <>Dites ce que vous pouvez faire, où et à partir de quand. Les entreprises qui cherchent un prestataire vous écrivent. <Link href="/disponibilites" className={LINK}>Voir les disponibilités</Link></> },
            { icon: Handshake, title: "Répondre", text: "Manifestez votre intérêt, répondez aux consultations, échangez avec le demandeur." },
            { icon: KanbanSquare, title: "Suivre vos dossiers", text: "Chaque opportunité dans un pipeline privé, jusqu'à « gagnée » ou « perdue » (offres Pro et Business)." },
          ]}
        />
      </Section>
      <Section id="tarif" tone="soft" title="Ce que ça coûte, et ce que nous ne faisons pas">
        <div className="grid gap-10 lg:grid-cols-2">
          <div className="space-y-4 leading-relaxed text-slate-700">
            <p>
              Recherche gratuite et sans limite, sans carte bancaire. L&apos;offre Gratuite inclut votre profil, 5 fiches d&apos;offres pour découvrir, 3 prises
              de contact par mois et 1 alerte ; les offres Pro et Business ajoutent les fiches et candidatures en plus grand nombre, les alertes illimitées et le
              pipeline. Voir les <Link href="/tarifs" className={LINK}>tarifs</Link>.
            </p>
            <p>
              Vous voulez être présenté directement à des entreprises ciblées ? Découvrez les{" "}
              <Link href="/prospection" className={LINK}>campagnes de visibilité : on fait votre prospection pour vous</Link>.
            </p>
            <p>
              Vous êtes ingénieur d&apos;affaires&nbsp;? Retrouvez vos outils étape par étape sur l&apos;
              <Link href="/ingenieurs-affaires" className={LINK}>espace ingénieurs d&apos;affaires</Link>.
            </p>
          </div>
          <CheckList
            no
            items={[
              "Pas de « leads garantis » ni de promesse de résultat.",
              "Pas de revente de vos données.",
              "Pas d'opportunité externe présentée comme un besoin déposé par un membre.",
            ]}
          />
        </div>
      </Section>
      <CtaBand title="Commencez par regarder les marchés près de chez vous">
        <ButtonLink href="/inscription" size="lg">Créer mon compte fournisseur</ButtonLink>
      </CtaBand>
    </>
  );
}
