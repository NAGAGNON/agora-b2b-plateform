import { Coins, Eye, FileLock2, ListChecks, MessagesSquare, Scale, StickyNote, Users } from "lucide-react";
import { PageHero } from "@/components/layout/page-hero";
import { CardGrid, CtaBand, Section, Steps } from "@/components/page-blocks";
import { ButtonLink } from "@/components/ui/button";
import { pageMetadata } from "@/lib/seo";

export const metadata = pageMetadata({
  title: "Trouver un prestataire : publiez votre besoin",
  description: "Publiez un besoin, une demande de devis, une consultation ou un appel d'offres privé et comparez les réponses.",
  path: "/demandeurs",
});

export default function BuyersPage() {
  return (
    <>
      <PageHero eyebrow="Acheteurs et donneurs d'ordres" image="/images/illustrations/reunion.webp" title="Pour les demandeurs" intro="Décrivez votre besoin une fois, recevez des réponses comparables, choisissez en confiance.">
        <div className="flex flex-wrap gap-3">
          <ButtonLink href="/publier" size="lg">Publier un besoin</ButtonLink>
          <ButtonLink href="/entreprises" size="lg" variant="outline">Parcourir l&apos;annuaire</ButtonLink>
        </div>
      </PageHero>
      <Section id="publier" split title="Publier en six étapes" intro="Un formulaire vous guide du début à la fin.">
        <Steps
          items={[
            { title: "Type", text: "Besoin, demande de devis, consultation privée ou appel d'offres privé." },
            { title: "Informations", text: "Titre, description, secteur, lieu, budget et date de démarrage souhaitée." },
            { title: "Besoin technique", text: "Compétences recherchées, prestations attendues et contraintes (horaires, sécurité, accès…)." },
            { title: "Conditions", text: "Date limite de réponse, nombre de fournisseurs souhaités, critères de sélection et confidentialité." },
            { title: "Aperçu", text: "Vous relisez votre annonce avant de l'envoyer." },
            { title: "Publication", text: "Notre équipe de modération relit l'annonce avant sa diffusion." },
          ]}
        />
      </Section>
      <Section id="gerer" tone="soft" title="Gérer vos consultations">
        <CardGrid
          cols={5}
          items={[
            { icon: Users, title: "Voir qui répond", text: "Les fournisseurs intéressés et les réponses reçues." },
            { icon: Scale, title: "Comparer", text: "Prix, délais et validité dans un tableau." },
            { icon: StickyNote, title: "Noter", text: "Chaque réponse en interne, sans que le fournisseur le voie." },
            { icon: ListChecks, title: "Choisir", text: "Présélectionner, demander des informations, accepter, décliner, sélectionner." },
            { icon: MessagesSquare, title: "Échanger", text: "Par messagerie, puis clôturer en indiquant le résultat si vous le souhaitez." },
          ]}
        />
      </Section>
      <Section id="confidentialite" title="Vous gardez la main sur ce qui est visible">
        <CardGrid
          items={[
            { icon: Eye, title: "Publication", text: "Vous choisissez si elle est publique ou réservée aux membres connectés." },
            { icon: Coins, title: "Budget", text: "Il peut rester interne." },
            { icon: FileLock2, title: "Documents", text: "Ils ne sont accessibles qu'aux membres connectés." },
          ]}
        />
      </Section>
      <CtaBand title="Décrivez votre besoin, les entreprises du métier vous répondent">
        <ButtonLink href="/publier" size="lg">Publier un besoin</ButtonLink>
      </CtaBand>
    </>
  );
}
