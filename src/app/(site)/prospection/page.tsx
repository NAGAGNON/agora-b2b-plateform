import Link from "next/link";
import { ContentPage } from "@/components/content-page";
import { ButtonLink } from "@/components/ui/button";
import { pageMetadata } from "@/lib/seo";
import { FORMULAS } from "@/lib/visibility";
import { freeLaunch } from "@/lib/billing/entitlements";
import { JsonLd, breadcrumbLd } from "@/components/json-ld";
import { siteUrl } from "@/lib/seo";

const FAQ = [
  { q: "Qui reçoit ma présentation ?", a: "Les entreprises que vous ciblez : par région, métier, taille et type d'entreprise. Le nombre d'entreprises correspondantes s'affiche pendant que vous choisissez." },
  { q: "Comment les entreprises me contactent-elles ?", a: "Par la messagerie de LinkProB2B : votre annonce ne contient ni téléphone ni e-mail, et chaque message arrive dans votre espace." },
  { q: "Que se passe-t-il si ma campagne n'atteint pas le nombre d'entreprises prévu ?", a: "Elle est prolongée une fois, automatiquement, pour compléter les présentations manquantes." },
  { q: "Puis-je suivre les résultats ?", a: "Oui : votre espace indique combien d'entreprises ont reçu votre présentation, ont ouvert votre fiche, demandent une mise en relation et vous ont écrit. Nous ne comptons jamais une simple ouverture d'e-mail comme un contact." },
  { q: "Une entreprise peut-elle être contactée plusieurs fois ?", a: "Non : chaque entreprise reçoit au plus 3 messages courts (une présentation, une relance 3 jours plus tard, un dernier message 4 jours après), puis plus rien. La séquence s'arrête dès qu'elle ouvre votre fiche, demande une mise en relation ou se désinscrit." },
  { q: "Les e-mails sont-ils envoyés en masse ?", a: "Non : ils partent en semaine, hors jours fériés, aux heures de bureau, étalés sur la journée, sous forme de messages courts et personnels, uniquement dans la zone que vous avez choisie." },
];

export const metadata = pageMetadata({
  title: "On fait votre prospection pour vous",
  description:
    "Des entreprises de votre zone découvrent la vôtre et demandent à être mises en relation en un clic. Ciblage strict par métier et département, messages courts et personnels, suivi des demandes.",
  path: "/prospection",
});

export default async function ProspectionPage() {
  const free = await freeLaunch();
  return (
    <ContentPage
      eyebrow="Campagnes de visibilité"
      image="/images/illustrations/poignee-de-main.webp"
      title="Des entreprises de votre zone demandent à vous rencontrer"
      intro="Vous choisissez qui toucher (métier, département). Nous leur présentons votre entreprise par un message court et personnel ; celles que ça intéresse demandent la mise en relation en un clic, depuis votre fiche."
    >
      <h2>Comment ça marche</h2>
      <ol>
        <li>
          <strong>Votre objectif</strong> : trouver des clients, des sous-traitants ou des partenaires.
        </li>
        <li>
          <strong>Votre ciblage</strong> : les régions, les métiers, la taille et le type des entreprises à qui vous voulez être présenté. Le nombre
          d&apos;entreprises correspondantes s&apos;affiche pendant que vous choisissez.
        </li>
        <li>
          <strong>Votre annonce</strong> : un titre, jusqu&apos;à 3 points forts et un court texte. Un bouton vous aide à l&apos;écrire plus clairement, sans
          rien inventer. Notre équipe la relit avant le premier envoi.
        </li>
        <li>
          <strong>Les présentations</strong> : chaque jour ouvré, des entreprises ciblées reçoivent un message court qui présente votre entreprise et renvoie vers votre fiche. Sans réponse, une relance part 3 jours plus tard, puis un dernier message ; jamais plus de 3. Pendant la campagne, votre
          entreprise apparaît aussi sur les pages d&apos;opportunités et sur la page des entreprises disponibles.
        </li>
        <li>
          <strong>Les mises en relation</strong> : depuis votre fiche, l&apos;entreprise intéressée clique sur « Je souhaite être mis en relation » (ou vous écrit). Vous recevez ses coordonnées, avec son accord, par e-mail et dans votre espace.
        </li>
      </ol>

      <h2>Vous suivez tout</h2>
      <p>Dans votre espace, vous voyez les entreprises présentées, celles qui ont ouvert votre fiche, les demandes de mise en relation et les messages reçus. Une simple ouverture d&apos;e-mail n&apos;est jamais comptée comme un contact.</p>

      <h2>Les formules</h2>
      <ul>
        {FORMULAS.map((f) => (
          <li key={f.key}>
            <strong>{f.label}</strong> : {f.daily} entreprises présentées par jour pendant {f.duration} jours, soit environ {f.daily * f.duration} entreprises
            {f.featured > 0 && <>, avec {f.featured} jours de mise en avant</>}.
          </li>
        ))}
      </ul>
      {free && (
        <p>
          <strong>Offert pendant le lancement</strong> : les campagnes sont gratuites pour le moment.
        </p>
      )}
      <p>
        <strong>Garantie</strong> : si votre campagne n&apos;a pas été présentée au nombre d&apos;entreprises prévu, elle est prolongée une fois,
        automatiquement.
      </p>

      <h2>Questions fréquentes</h2>
      {FAQ.map((f) => (
        <div key={f.q}>
          <h3>{f.q}</h3>
          <p>{f.a}</p>
        </div>
      ))}

      <h2>Ce que nous ne faisons pas</h2>
      <ul>
        <li>Pas de promesse de résultat ni de « clients garantis » ;</li>
        <li>Pas de revente de vos données ;</li>
        <li>Pas de démarchage en votre nom sans relecture de votre annonce.</li>
      </ul>

      <div className="mt-6 flex flex-wrap gap-3 not-prose">
        <ButtonLink href="/inscription?suite=/dashboard/visibilite">Lancer ma campagne</ButtonLink>
        <ButtonLink href="/tarifs" variant="outline">
          Voir les tarifs
        </ButtonLink>
      </div>
      <p className="mt-3 text-sm text-slate-500 not-prose">Annonce relue par notre équipe · Zone strictement respectée · Au plus 3 messages par entreprise</p>
      <JsonLd
        data={[
          breadcrumbLd([
            { name: "Accueil", path: "/" },
            { name: "On fait votre prospection pour vous", path: "/prospection" },
          ]),
          {
            "@context": "https://schema.org",
            "@type": "Service",
            name: "Campagnes de visibilité B2B",
            serviceType: "Prospection B2B",
            areaServed: { "@type": "Country", name: "France" },
            provider: { "@type": "Organization", name: "LinkProB2B", url: siteUrl() },
            url: `${siteUrl()}/prospection`,
            description: "Présentation de votre entreprise à des entreprises ciblées (métier, département, taille), avec mise en relation en un clic et suivi des demandes.",
          },
          {
            "@context": "https://schema.org",
            "@type": "FAQPage",
            mainEntity: FAQ.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })),
          },
        ]}
      />
      <p className="mt-4 text-sm">
        Déjà inscrit ? <Link href="/dashboard/visibilite">Créer ma campagne</Link>
      </p>
    </ContentPage>
  );
}
