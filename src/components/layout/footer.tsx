import Link from "next/link";
import { Logo } from "@/components/logo";
import { SLOGAN } from "@/lib/constants";
import { SAME_AS } from "@/components/json-ld";
import { REGIONS } from "@/lib/geo";

const COLUMNS = [
  {
    title: "Trouver un marché",
    links: [
      { href: "/opportunites", label: "Explorer les opportunités" },
      { href: "/sous-traitance", label: "Sous-traitance" },
      { href: "/independants", label: "Missions freelance" },
      { href: "/acheteurs", label: "Acheteurs publics" },
      { href: "/resultats", label: "Résultats des marchés publics" },
    ],
  },
  {
    title: "Trouver un prestataire",
    links: [
      { href: "/publier", label: "Publier un besoin" },
      { href: "/entreprises", label: "Annuaire des entreprises" },
      { href: "/disponibilites", label: "Entreprises disponibles" },
      { href: "/prospection", label: "On fait votre prospection" },
      { href: "/demandeurs", label: "Pour les demandeurs" },
    ],
  },
  {
    title: "Guides et conseils",
    links: [
      { href: "/ressources", label: "Ressources et guides" },
      { href: "/analyses", label: "Analyses des marchés" },
      { href: "/ressources/ou-trouver-des-appels-d-offres", label: "Où trouver des appels d'offres" },
      { href: "/ressources/comparatif-sites-appels-d-offres", label: "Comparatif des sites d'appels d'offres" },
      { href: "/comment-ca-marche", label: "Comment ça marche" },
      { href: "/faq", label: "Questions fréquentes" },
    ],
  },
  {
    title: "LinkProB2B",
    links: [
      { href: "/a-propos", label: "À propos" },
      { href: "/tarifs", label: "Tarifs" },
      { href: "/fournisseurs", label: "Pour les fournisseurs" },
      { href: "/ingenieurs-affaires", label: "Pour les ingénieurs d'affaires" },
      { href: "/contact", label: "Contact" },
      { href: "/contact?objet=signalement", label: "Signaler un contenu" },
    ],
  },
  {
    title: "Informations légales",
    links: [
      { href: "/mentions-legales", label: "Mentions légales" },
      { href: "/cgu", label: "Conditions générales d'utilisation" },
      { href: "/confidentialite", label: "Politique de confidentialité" },
      { href: "/cookies", label: "Politique cookies" },
      { href: "/conditions-abonnement", label: "Conditions d'abonnement" },
    ],
  },
];

/** Liens vers les pages d'appels d'offres les plus recherchées (maillage interne : texte du lien = mot-clé). */
const TOP_TRADES = [
  { slug: "travaux-btp", label: "BTP" },
  { slug: "nettoyage-proprete", label: "Nettoyage" },
  { slug: "informatique", label: "Informatique" },
  { slug: "transport-logistique", label: "Transport" },
  { slug: "espaces-verts", label: "Espaces verts" },
  { slug: "securite-surete", label: "Sécurité" },
  { slug: "restauration-alimentation", label: "Restauration" },
  { slug: "formation", label: "Formation" },
];

export function Footer() {
  return (
    <footer className="mt-auto bg-navy text-slate-300">
      <div className="container-page grid grid-cols-2 gap-x-6 gap-y-10 py-12 lg:grid-cols-5 lg:gap-x-10">
        <div className="flex flex-col gap-3 border-b border-white/10 col-span-2 pb-8 sm:flex-row sm:items-center sm:justify-between lg:col-span-5">
          <Logo variant="white" />
          <p className="text-sm">
            {SLOGAN} <span className="text-slate-400">La plateforme B2B française.</span>
          </p>
        </div>
        {COLUMNS.map((c) => (
          <nav key={c.title} aria-label={c.title}>
            <h2 className="text-sm font-bold text-white">{c.title}</h2>
            <ul className="mt-3 space-y-2 text-sm">
              {c.links.map((l) => (
                <li key={l.href}>
                  <Link href={l.href} className="hover:text-white hover:underline">
                    {l.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        ))}
      </div>
      <div className="container-page grid gap-6 border-t border-white/10 py-8 text-sm sm:grid-cols-2">
        <nav aria-label="Les appels d'offres de chaque région">
          <h2 className="text-sm font-bold text-white">Les appels d&apos;offres de chaque région</h2>
          <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5">
            {REGIONS.map((r) => (
              <li key={r.slug}>
                <Link href={`/opportunites/${r.slug}`} className="hover:text-white hover:underline">
                  <span className="sr-only">Appels d&apos;offres </span>{r.name}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
        <nav aria-label="Les appels d'offres de chaque métier">
          <h2 className="text-sm font-bold text-white">Les appels d&apos;offres de chaque métier</h2>
          <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5">
            {TOP_TRADES.map((t) => (
              <li key={t.slug}>
                <Link href={`/opportunites/${t.slug}`} className="hover:text-white hover:underline">
                  <span className="sr-only">Appels d&apos;offres </span>{t.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      </div>
      <div className="border-t border-white/10">
        <div className="container-page flex flex-col gap-2 py-4 text-xs text-slate-400 sm:flex-row sm:items-center sm:justify-between">
          <p>
            © {new Date().getFullYear()} LinkProB2B.{" "}
            <a href={SAME_AS[0]} target="_blank" rel="noopener" className="ml-2 font-semibold text-slate-300 hover:text-white hover:underline">
              LinkedIn
            </a>
          </p>
          <nav aria-label="Liens légaux" className="flex flex-wrap gap-x-4 gap-y-1">
            <Link href="/mentions-legales" className="hover:text-white hover:underline">Mentions légales</Link>
            <Link href="/cgu" className="hover:text-white hover:underline">CGU</Link>
            <Link href="/confidentialite" className="hover:text-white hover:underline">Confidentialité</Link>
            <Link href="/cookies" className="hover:text-white hover:underline">Cookies</Link>
          </nav>
        </div>
      </div>
    </footer>
  );
}
