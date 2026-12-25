import Link from "next/link";
import { PageHero } from "@/components/layout/page-hero";
import { CheckList, CtaBand, Questions, Section, Steps } from "@/components/page-blocks";
import { cn } from "@/lib/cn";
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
    <>
      <PageHero
        eyebrow="Campagnes de visibilité"
        image="/images/illustrations/poignee-de-main.webp"
        title="Des entreprises de votre zone demandent à vous rencontrer"
        intro="Vous choisissez qui toucher (métier, département). Nous leur présentons votre entreprise par un message court et personnel ; celles que ça intéresse demandent la mise en relation en un clic, depuis votre fiche."
      >
        <div className="flex flex-wrap gap-3">
          <ButtonLink href="/inscription?suite=/dashboard/visibilite" size="lg">Lancer ma campagne</ButtonLink>
          <ButtonLink href="/tarifs" size="lg" variant="outline">Voir les tarifs</ButtonLink>
        </div>
        <p className="mt-3 text-sm text-slate-600">Annonce relue par notre équipe, zone strictement respectée, au plus 3 messages par entreprise.</p>
      </PageHero>
      <Section id="etapes" split title="Comment ça marche" intro="Vous préparez votre campagne une fois, nous nous occupons des présentations.">
        <Steps
          items={[
            { title: "Votre objectif", text: "Trouver des clients, des sous-traitants ou des partenaires." },
            { title: "Votre ciblage", text: "Les régions, les métiers, la taille et le type des entreprises à qui vous voulez être présenté. Le nombre d'entreprises correspondantes s'affiche pendant que vous choisissez." },
            { title: "Votre annonce", text: "Un titre, jusqu'à 3 points forts et un court texte. Un bouton vous aide à l'écrire plus clairement, sans rien inventer. Notre équipe la relit avant le premier envoi." },
            { title: "Les présentations", text: "Chaque jour ouvré, des entreprises ciblées reçoivent un message court qui présente votre entreprise. Sans réponse, une relance avec le lien vers votre fiche part 3 jours plus tard, puis un dernier message ; jamais plus de 3. Pendant la campagne, votre entreprise apparaît aussi sur les pages d'opportunités et sur la page des entreprises disponibles." },
            { title: "Les mises en relation", text: "Depuis votre fiche, l'entreprise intéressée clique sur « Je souhaite être mis en relation » (ou vous écrit). Vous recevez ses coordonnées, avec son accord, par e-mail et dans votre espace." },
          ]}
        />
      </Section>
      <Section id="formules" tone="soft" title="Les formules" intro={free ? <><strong>Offert pendant le lancement</strong> : les campagnes sont gratuites pour le moment.</> : undefined}>
        <ul className="grid gap-4 md:grid-cols-3">
          {FORMULAS.map((f) => (
            <li key={f.key} className={cn("rounded-2xl border bg-white p-6", f.recommended ? "border-teal ring-2 ring-teal/30" : "border-slate-200")}>
              <h3 className="text-lg font-bold text-navy">{f.label}</h3>
              <p className="mt-2 text-3xl font-extrabold text-navy">
                {f.daily} <span className="text-base font-semibold text-slate-600">entreprises par jour</span>
              </p>
              <p className="mt-2 text-slate-700">
                Pendant {f.duration} jours, soit environ {(f.daily * f.duration).toLocaleString("fr-FR")} entreprises{f.featured > 0 && <>, avec {f.featured} jours de mise en avant</>}.
              </p>
            </li>
          ))}
        </ul>
        <p className="mt-6 max-w-3xl leading-relaxed text-slate-700">
          <strong>Garantie</strong> : si votre campagne n&apos;a pas été présentée au nombre d&apos;entreprises prévu, elle est prolongée une fois, automatiquement.
        </p>
      </Section>
      <Section id="suivi" title="Vous suivez tout">
        <div className="grid gap-10 lg:grid-cols-2">
          <p className="leading-relaxed text-slate-700">
            Dans votre espace, vous voyez les entreprises présentées, celles qui ont ouvert votre fiche, les demandes de mise en relation et les messages reçus.
            Une simple ouverture d&apos;e-mail n&apos;est jamais comptée comme un contact.
          </p>
          <div>
            <h3 className="mb-4 text-lg font-bold text-navy">Ce que nous ne faisons pas</h3>
            <CheckList
              no
              items={[
                "Pas de promesse de résultat ni de « clients garantis ».",
                "Pas de revente de vos données.",
                "Pas de démarchage en votre nom sans relecture de votre annonce.",
              ]}
            />
          </div>
        </div>
      </Section>
      <Section id="questions" tone="soft" split title="Questions fréquentes">
        <Questions items={FAQ} />
      </Section>
      <CtaBand title="Choisissez les entreprises à qui vous voulez être présenté" text={<>Déjà inscrit ? <Link href="/dashboard/visibilite">Créer ma campagne</Link></>}>
        <ButtonLink href="/inscription?suite=/dashboard/visibilite" size="lg">Lancer ma campagne</ButtonLink>
      </CtaBand>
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
    </>
  );
}
