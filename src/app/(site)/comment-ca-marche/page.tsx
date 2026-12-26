import Link from "next/link";
import { BadgeCheck, ClipboardList, FileSearch, Flag, Gavel, Lightbulb, ReceiptText } from "lucide-react";
import { PageHero } from "@/components/layout/page-hero";
import { CardGrid, CtaBand, Section, Steps } from "@/components/page-blocks";
import { ButtonLink } from "@/components/ui/button";
import { pageMetadata } from "@/lib/seo";
import { PIPELINE_STAGES } from "@/lib/constants";

export const metadata = pageMetadata({
  title: "Comment ça marche : trouver un marché et y répondre",
  description: "Comment fonctionne LinkProB2B : opportunités actualisées chaque jour, recherche, alertes, publication de besoins, réponses, messagerie et pipeline.",
  path: "/comment-ca-marche",
});

export default function HowItWorksPage() {
  return (
    <>
      <PageHero eyebrow="Mode d'emploi" image="/images/illustrations/ordinateurs.webp" title="Comment ça marche" intro="LinkProB2B connecte les entreprises qui ont un besoin avec les entreprises capables d'y répondre." />
      <Section id="fournisseur" split title="Vous cherchez des marchés" intro="Quatre étapes, de votre inscription au suivi de vos réponses.">
        <Steps
          items={[
            {
              title: "Créez votre compte et le profil de votre entreprise",
              text: "L'inscription est gratuite. Le profil de l'entreprise (secteurs, compétences, zone d'intervention) apparaît dans l'annuaire si vous le souhaitez et sert aux recommandations d'opportunités. Plusieurs collègues peuvent rejoindre la même entreprise.",
            },
            {
              title: "Trouvez les opportunités de votre métier",
              text: "Recherchez par mots-clés, secteur, localisation et rayon, type, statut ou date limite. Enregistrez vos recherches, créez des alertes (immédiates, quotidiennes ou hebdomadaires) et mettez des opportunités en favoris.",
            },
            {
              title: "Répondez",
              text: "Sur un besoin publié sur LinkProB2B, cliquez sur « Envoyer un message » pour écrire à l'entreprise, puis « Répondre à la consultation » pour envoyer votre proposition (message, prix, délai, validité, pièces jointes).",
            },
            {
              title: "Échangez et suivez votre pipeline",
              text: `La messagerie s'ouvre entre un demandeur et un fournisseur dès qu'un intérêt ou une réponse existe. Côté fournisseur, un pipeline privé suit chaque opportunité : ${PIPELINE_STAGES.map((s) => s.label.toLowerCase()).join(" → ").replace(" → perdue", " ou perdue")}.`,
            },
          ]}
        />
      </Section>
      <Section
        id="demandeur"
        tone="soft"
        title="Vous avez un besoin à publier"
        intro="Quatre formats sont disponibles. Chaque publication est relue par l'équipe de modération avant diffusion."
      >
        <CardGrid
          cols={4}
          items={[
            { icon: Lightbulb, title: "Besoin", text: "Vous recherchez un prestataire ou un fournisseur." },
            { icon: ReceiptText, title: "Demande de devis", text: "Vous souhaitez plusieurs propositions chiffrées." },
            { icon: ClipboardList, title: "Consultation privée", text: "Consultation structurée, avec critères et date limite." },
            { icon: Gavel, title: "Appel d'offres privé", text: "Cahier des charges, documents, critères, présélection et sélection." },
          ]}
        />
        <p className="mt-6 max-w-3xl leading-relaxed text-slate-700">
          Une publication passe de brouillon à en attente de validation, puis publiée, et enfin clôturée ou expirée avant d&apos;être archivée. Vous recevez
          les manifestations d&apos;intérêt et les réponses, que vous pouvez présélectionner, comparer, accepter ou décliner, avant de clôturer la consultation.
        </p>
      </Section>
      <Section id="officielles" title="Les appels d'offres publics">
        <div className="grid gap-8 lg:grid-cols-2">
          <p className="leading-relaxed text-slate-700">
            Les appels d&apos;offres publics proviennent de sources officielles (BOAMP, TED) et sont actualisés automatiquement chaque jour : nouvelles
            annonces ajoutées, annonces modifiées mises à jour, doublons entre sources regroupés, opportunités expirées retirées des résultats actifs.
          </p>
          <p className="leading-relaxed text-slate-700">
            Elles sont toujours signalées comme « Opportunité externe », avec la source, la référence et la date de dernière actualisation. La candidature se
            fait sur le site source : LinkProB2B n&apos;est pas l&apos;organisme qui publie ces marchés et ne transmet pas de candidature à votre place.
          </p>
        </div>
      </Section>
      <Section id="confiance" tone="soft" title="Pourquoi vous pouvez nous faire confiance">
        <CardGrid
          items={[
            { icon: FileSearch, title: "Provenance affichée", text: "La provenance est toujours affichée, et les données de démonstration sont clairement identifiées." },
            { icon: BadgeCheck, title: "Entreprise vérifiée", text: "Le badge « Entreprise vérifiée » n'est donné qu'après contrôle par notre équipe." },
            { icon: Flag, title: "Signalement", text: "Vous pouvez signaler chaque fiche, chaque profil et chaque message." },
          ]}
        />
      </Section>
      <CtaBand
        title="Regardez les marchés de votre métier"
        text={
          <>
            Vous pouvez aussi lire les <Link href="/tarifs">tarifs</Link> et les <Link href="/faq">questions fréquentes</Link>.
          </>
        }
      >
        <ButtonLink href="/inscription" size="lg">Créer mon profil gratuit</ButtonLink>
        <ButtonLink href="/opportunites" size="lg" variant="outline">Découvrir les opportunités</ButtonLink>
      </CtaBand>
    </>
  );
}
