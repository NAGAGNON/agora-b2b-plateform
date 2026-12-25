import type { LucideIcon } from "lucide-react";
import { CreditCard, MessagesSquare, Search } from "lucide-react";
import { PageHero } from "@/components/layout/page-hero";
import { CtaBand, Questions } from "@/components/page-blocks";
import { ButtonLink } from "@/components/ui/button";
import { pageMetadata } from "@/lib/seo";
import { JsonLd, faqLd } from "@/components/json-ld";

export const metadata = pageMetadata({
  title: "Questions fréquentes",
  description: "Sources des opportunités, actualisation quotidienne, couverture France entière, offres Gratuit, Pro et Business : réponses aux questions fréquentes.",
  path: "/faq",
});

const FAQ: [string, string][] = [
  ["Qu'est-ce que LinkProB2B ?", "Une plateforme B2B française qui centralise les opportunités commerciales — appels d'offres publics, consultations et besoins publiés par des entreprises — et facilite la mise en relation entre entreprises : acheteurs, fournisseurs, prestataires et partenaires, partout en France."],
  ["D'où viennent les opportunités ?", "De deux origines, toujours indiquées : les avis officiels de marchés publics (BOAMP — Direction de l'information légale et administrative, et TED — Office des publications de l'Union européenne), et les besoins publiés directement par les entreprises inscrites. Chaque opportunité externe renvoie vers l'annonce officielle, qui fait foi."],
  ["Les opportunités sont-elles à jour ?", "Oui : la base est actualisée automatiquement chaque jour. Les nouvelles annonces sont ajoutées, celles modifiées à la source sont mises à jour, les doublons entre sources sont regroupés et les opportunités dont la date limite est dépassée sont retirées des résultats actifs (elles restent consultables via le filtre « Clôturées ou expirées »)."],
  ["Quelles régions sont couvertes ?", "Toute la France : métropole et outre-mer. Vous pouvez filtrer par région, département, ville, code postal ou rayon autour d'une ville."],
  ["LinkProB2B est-il payant ?", "La recherche des opportunités est gratuite et sans limite, sans carte bancaire. L'offre Gratuite inclut aussi un profil d'entreprise, 5 fiches d'offres détaillées et 2 liens vers l'annonce officielle par mois, 2 candidatures guidées par mois, 1 alerte et 3 prises de contact par mois. Pro (29 € HT/mois ou 290 € HT/an) donne 100 fiches par mois, 20 candidatures, les liens officiels sans limite et 1 collègue. Business (59 € HT/mois ou 590 € HT/an) est sans limite, pour toute l'équipe. L'abonnement annuel offre 2 mois. Les campagnes de visibilité se prennent à part. Voir la page Tarifs."],
  ["LinkProB2B garantit-il l'obtention de marchés ?", "Non. LinkProB2B vous aide à repérer des opportunités et des partenaires ; l'obtention d'un contrat dépend de vos échanges et de vos offres. Les conditions de candidature aux marchés publics sont celles de l'avis officiel."],
  ["Quelle différence entre un besoin publié et une opportunité externe ?", "Un « Besoin publié sur LinkProB2B » est déposé par une entreprise membre : vous y répondez sur la plateforme. Une « Opportunité externe » est référencée depuis une source officielle : la candidature se fait sur le site source, indiqué sur la fiche."],
  ["Comment recevoir les opportunités qui me concernent ?", "Créez votre compte puis complétez votre profil (secteurs, zone, compétences) : vous obtenez des recommandations et pouvez créer des alertes e-mail (immédiates, quotidiennes ou hebdomadaires) par secteur, région, département, mots-clés ou type."],
  ["Les publications sont-elles vérifiées ?", "Chaque besoin publié par une entreprise est relu par la modération avant diffusion. Le badge « Entreprise vérifiée » n'est attribué qu'après un contrôle par notre équipe. Les informations des profils restent déclarées par les entreprises."],
  ["Qui voit ma réponse à une consultation ?", "Uniquement votre entreprise et l'entreprise qui a publié la consultation. Les autres fournisseurs ne la voient pas."],
  ["Mon pipeline est-il visible par d'autres ?", "Non. Le pipeline (offres Pro et Business) est strictement privé à votre entreprise, y compris vis-à-vis de l'équipe LinkProB2B."],
  ["Puis-je contacter directement n'importe quelle entreprise ?", "La messagerie s'ouvre dans le cadre d'une opportunité : entre le demandeur et un fournisseur ayant manifesté son intérêt ou répondu. Cela limite les sollicitations non désirées."],
  ["Comment résilier un abonnement ?", "Depuis « Mon abonnement », en quelques clics (portail sécurisé Stripe). La résiliation prend effet à la fin de la période payée ; votre entreprise repasse alors à l'offre Gratuite sans perte de données."],
  ["Comment signaler un contenu ?", "Chaque fiche, profil et message dispose d'un bouton « Signaler ». Vous pouvez aussi utiliser la page Contact."],
  ["Comment supprimer mon compte ou exporter mes données ?", "Depuis votre espace, rubrique Paramètres : export au format JSON et suppression définitive du compte."],
];

/** Questions rangées par thème ; toute question non classée reste affichée dans le dernier thème. */
const THEMES: { id: string; title: string; icon: LucideIcon; match: string[] }[] = [
  { id: "opportunites", title: "Les opportunités", icon: Search, match: ["D'où viennent", "sont-elles à jour", "Quelles régions", "Quelle différence", "Comment recevoir", "l'obtention de marchés"] },
  { id: "entreprises", title: "Les échanges entre entreprises", icon: MessagesSquare, match: ["sont-elles vérifiées", "Qui voit ma réponse", "Mon pipeline", "contacter directement", "signaler un contenu"] },
  { id: "compte", title: "LinkProB2B, tarifs et compte", icon: CreditCard, match: [] },
];
const themeOf = (q: string) => THEMES.find((t) => t.match.some((m) => q.includes(m)))?.id ?? "compte";

export default function FaqPage() {
  return (
    <>
      <PageHero compact eyebrow="Aide" title="Questions fréquentes" intro="Tout ce qu'il faut savoir sur les opportunités, leurs sources, leur actualisation et les offres LinkProB2B." />
      <JsonLd data={faqLd(FAQ.map(([question, answer]) => ({ question, answer })))} />
      <div className="container-page grid gap-10 py-10 sm:py-14 lg:grid-cols-[260px_minmax(0,1fr)]">
        <nav aria-label="Thèmes" className="lg:sticky lg:top-24 lg:self-start">
          <ul className="flex flex-wrap gap-2 lg:flex-col">
            {THEMES.map((t) => (
              <li key={t.id}>
                <a href={`#${t.id}`} className="flex items-center gap-2.5 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm font-semibold text-navy transition hover:border-teal hover:text-teal-700">
                  <t.icon className="size-4 text-teal-700" aria-hidden /> {t.title}
                </a>
              </li>
            ))}
          </ul>
        </nav>
        <div className="space-y-12">
          {THEMES.map((t) => (
            <section key={t.id} id={t.id} aria-labelledby={`${t.id}-titre`} className="scroll-mt-24">
              <h2 id={`${t.id}-titre`} className="mb-4 text-2xl font-extrabold text-navy">{t.title}</h2>
              <Questions items={FAQ.filter(([q]) => themeOf(q) === t.id).map(([q, a]) => ({ q, a }))} />
            </section>
          ))}
        </div>
      </div>
      <CtaBand title="Vous ne trouvez pas votre réponse ?" text="Écrivez-nous, nous vous répondons directement.">
        <ButtonLink href="/contact" size="lg">Nous contacter</ButtonLink>
      </CtaBand>
    </>
  );
}
