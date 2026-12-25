import Link from "next/link";
import { CalendarClock, Check, MapPin, Tag } from "lucide-react";
import { WELCOME_MONTHS, WELCOME_PRO_HT, euros, offerPlan } from "@/lib/billing/offer";
import type { Discovery } from "@/lib/billing/discovery";

export type QuotaReason = "VIEWS" | "DAYS" | "FORMER" | null;

const PRO_GAINS = ["20 candidatures préparées avec vous, pièce par pièce", "Les nouvelles offres de votre métier chaque matin", "Prévenu dès que le gagnant est publié"];

export function quotaTitle(reason: QuotaReason, plan: string, used: number, limit: number): string {
  if (plan === "PRO") return `Vous avez ouvert ${used} offres sur ${limit} ce mois-ci`;
  if (reason === "FORMER") return "La période gratuite de LinkProB2B est terminée";
  if (reason === "DAYS") return "Vos 3 jours de découverte sont terminés";
  return `Vous avez découvert vos ${limit} offres gratuites`;
}

/** Découverte gratuite en cours : où il en est, sans surprise à la fin. */
export function counterText(d: Pick<Discovery, "used" | "limit" | "days" | "max_days">): string {
  if (d.used >= d.limit) return "C'était votre dernière offre gratuite";
  if (d.days >= d.max_days) return "Dernier jour de votre découverte gratuite";
  return `${d.used} offre${d.used > 1 ? "s" : ""} ouverte${d.used > 1 ? "s" : ""} sur ${d.limit}, découverte gratuite`;
}

export function DiscoveryCounter({ d }: { d: Discovery }) {
  return (
    <div className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl bg-white px-4 py-3 text-[15px] ring-1 ring-slate-200" data-testid="discovery-counter">
      <span className="flex gap-1.5" aria-hidden>
        {Array.from({ length: d.limit }, (_, i) => (
          <span key={i} className={`h-1.5 w-5 rounded-full ${i < d.used ? "bg-teal-700" : "bg-slate-200"}`} />
        ))}
      </span>
      <span className="order-last w-full font-semibold text-navy sm:order-none sm:w-auto">{counterText(d)}</span>
      <Link href="/tarifs" className="ml-auto font-bold text-teal-700 hover:underline">
        Voir les formules
      </Link>
    </div>
  );
}

/**
 * Fin de l'accès aux fiches (Gratuit : 5 fiches ou 3 jours ; Pro : 100 par mois). L'essentiel de l'offre reste
 * lisible ; le reste est un décor flouté, sans le vrai contenu (rien à récupérer dans la page).
 * `welcome` : tarif de bienvenue des nouveaux inscrits.
 */
export function OfferQuotaWall({ id, title, buyer, deadline, location, sector, used, limit, plan, reason = null, welcome = false, missed }: {
  id: string; title: string; buyer: string | null; deadline: string | null; location?: string | null; sector?: string | null; used: number; limit: number; plan: string; reason?: QuotaReason; welcome?: boolean; missed?: number | null;
}) {
  const fromPro = plan === "PRO";
  const date = deadline ? new Date(deadline).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Paris" }) : null;
  const pro = offerPlan("PRO");
  const business = offerPlan("BUSINESS");
  const back = encodeURIComponent(`/opportunites/${id}`);
  const chips = [date && { icon: CalendarClock, text: `Date limite : ${date}` }, location && { icon: MapPin, text: location }, sector && { icon: Tag, text: sector }].filter(Boolean) as { icon: typeof Tag; text: string }[];
  return (
    <div className="bg-slate-50/60">
      <div className="container-page py-6 sm:py-10">
        <nav aria-label="Fil d'Ariane" className="mx-auto mb-4 max-w-3xl text-sm text-slate-500">
          <Link href="/opportunites" className="hover:underline">Revenir aux offres</Link>
        </nav>
        <article className="relative mx-auto max-w-3xl overflow-hidden rounded-[2rem] bg-white p-5 shadow-sm ring-1 ring-slate-200 sm:p-9" data-testid="offer-wall">
          <h1 className="font-heading text-[1.4rem] leading-tight font-extrabold text-balance text-navy sm:text-3xl">{title}</h1>
          {buyer && <p className="mt-2 font-semibold text-navy">{buyer}</p>}
          <ul className="mt-4 flex flex-wrap gap-2 text-sm">
            {chips.map(({ icon: Icon, text }) => (
              <li key={text} className="inline-flex items-center gap-1.5 rounded-2xl px-3 py-1.5 font-semibold text-navy ring-1 ring-slate-200">
                <Icon className="size-4 shrink-0 text-slate-500" aria-hidden /> {text}
              </li>
            ))}
          </ul>
          <div className="relative mt-6">
            {/* Décor : aucune information réelle de l'offre */}
            <div className="pointer-events-none absolute inset-0 space-y-5 overflow-hidden blur-[7px] select-none" aria-hidden>
              <div className="h-24 rounded-2xl bg-sky" />
              <div className="grid grid-cols-2 gap-4">
                <div className="h-36 rounded-2xl bg-slate-200" />
                <div className="h-36 rounded-2xl bg-teal-100" />
              </div>
              {["w-full", "w-11/12", "w-4/5", "w-full", "w-2/3"].map((w, i) => (
                <div key={i} className={`h-4 rounded bg-slate-300 ${w}`} />
              ))}
              <div className="h-14 w-1/2 rounded-2xl bg-teal-300" />
            </div>
            <div className="relative py-7 sm:py-9">
              <div className="mx-auto max-w-[30rem] rounded-2xl bg-pine p-6 text-teal-100 shadow-[0_18px_44px_rgb(10_26_51/0.22)] sm:p-7">
                <h2 className="font-heading text-[21px] leading-snug font-extrabold text-balance text-white sm:text-2xl">{quotaTitle(reason, plan, used, limit)}</h2>
                <p className="mt-2 text-[15px] leading-relaxed text-balance">
                  {fromPro ? "Avec Business, les offres et les candidatures sont illimitées, pour toute votre équipe." : "Pour lire celle-ci, et jusqu'à 100 offres par mois, passez à Pro."}
                </p>
                {missed && missed >= 3 ? (
                  <p className="mt-2 text-[15px] font-semibold text-white" data-testid="missed-offers">
                    {missed} autres offres de votre métier ont été publiées ce mois-ci dans votre région.
                  </p>
                ) : null}
                <p className="mt-4 flex flex-wrap items-baseline gap-x-2.5 text-white">
                  <span className="font-heading text-[38px] leading-none font-extrabold tracking-tight">{euros(fromPro ? business.priceHT : welcome ? WELCOME_PRO_HT : pro.priceHT)}</span>
                  {welcome && !fromPro && <span className="text-teal-200 line-through">{euros(pro.priceHT)}</span>}
                  <span className="text-[15px] text-teal-100">HT / mois</span>
                </p>
                <p className="mt-1.5 text-sm" data-testid={welcome ? "welcome-price" : undefined}>
                  {welcome && !fromPro ? `Pendant ${WELCOME_MONTHS} mois, puis ${euros(pro.priceHT)}. Sans engagement.` : "Sans engagement, arrêt en un clic."}
                </p>
                <Link href={fromPro ? "/dashboard/abonnement" : `/essai?offre=PRO&retour=${back}`} className="mt-4 flex min-h-12 items-center justify-center rounded-xl bg-teal px-5 py-3 font-bold text-navy transition hover:bg-teal-400">
                  {fromPro ? "Passer à Business" : "Passer à Pro"}
                </Link>
                {!fromPro && (
                  <ul className="mt-5 space-y-2 border-t border-white/20 pt-4 text-[15px]">
                    {PRO_GAINS.map((g) => (
                      <li key={g} className="flex gap-2.5">
                        <Check className="mt-0.5 size-4 shrink-0 text-teal-300" strokeWidth={3} aria-hidden /> {g}
                      </li>
                    ))}
                  </ul>
                )}
                <Link href={`/tarifs?retour=${back}`} className="mt-4 block py-1 text-center text-sm font-semibold text-white underline underline-offset-4">
                  Comparer les formules
                </Link>
              </div>
            </div>
          </div>
          <p className="relative text-center text-sm text-slate-600">
            {fromPro ? "Les offres déjà ouvertes ce mois-ci restent accessibles. Le compteur repart à zéro le 1er du mois." : "Les offres déjà ouvertes et vos candidatures restent accessibles."}
          </p>
        </article>
      </div>
    </div>
  );
}
