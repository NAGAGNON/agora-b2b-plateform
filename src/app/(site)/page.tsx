import { buyerLabel, offerTitle } from "@/lib/readable-offer";
import Link from "next/link";
import Image from "next/image";
import { ArrowRight, Building2, CalendarClock, Handshake, MapPin } from "lucide-react";
import { SearchBar } from "@/components/opportunities/search-bar";
import { TrackedButtonLink, TrackedLink } from "@/components/ui/tracked-link";
import { Notice } from "@/components/ui/notice";
import { searchOpportunities } from "@/lib/queries/opportunities";
import { parseOpportunityFilters } from "@/lib/search-params";
import { getMemberCompanies, getPlatformStats, getPublicActivity, getSectors, liveStats } from "@/lib/queries/platform";
import { MemberProof } from "@/components/home/member-proof";
import { PlatformProof } from "@/components/home/platform-proof";
import { PricingPlans } from "@/components/billing/pricing-plans";
import { cardTrial } from "@/lib/billing/card-trial";
import { Testimonials } from "@/components/home/testimonials";
import { pageMetadata } from "@/lib/seo";
import { createClient } from "@/lib/supabase/server";
import { deadlineLabel, formatDate } from "@/lib/format";
import { REGIONS } from "@/lib/geo";
import { homeRegions } from "@/lib/growth/engine";
import { groupSectors } from "@/lib/sector-families";
import { SectorVisual } from "@/components/opportunities/sector-visual";
import { HeroVideo } from "@/components/home/hero-video";
import { DirectoryShowcase } from "@/components/home/directory-showcase";
import { VisibilityShowcase } from "@/components/home/visibility-showcase";
import { freeLaunch } from "@/lib/billing/entitlements";

export const metadata = pageMetadata({
  title: "LinkProB2B — Trouvez des opportunités B2B, gagnez du temps",
  description:
    "Appels d'offres publics et besoins d'entreprises triés pour votre métier, aide à la réponse et prospection B2B. Gagnez du temps, développez votre activité. Gratuit.",
  path: "/",
});

const dayAgo = () => new Date(Date.now() - 86_400_000).toISOString();

export default async function HomePage(props: PageProps<"/">) {
  const sp = await props.searchParams;
  const supabase = await createClient();
  // Base lente ou indisponible : chaque bloc a sa valeur de repli, la page s'affiche toujours
  const safe = <T, F = T>(p: PromiseLike<T>, fallback: F): Promise<T | F> => Promise.resolve(p).catch(() => fallback);
  const free = await freeLaunch().catch(() => false);
  const trial = await cardTrial().catch(() => ({ enabled: false, days: 7 }));
  const [sectors, { data: analyses }, latest, stats, { data: growth }, { total: needsTotal, rows: needsRows }, memberCompanies, activity] = await Promise.all([
    safe(getSectors(), []),
    safe(supabase.from("articles").select("slug, title, published_at").eq("status", "PUBLISHED").order("published_at", { ascending: false }).limit(3), { data: null }),
    // Même calcul que la page « Explorer les opportunités » (opportunités ouvertes), trois plus récentes en aperçu
    safe(searchOpportunities(parseOpportunityFilters({ tri: "recent" }), 5), { rows: [], total: 0, error: true as const }),
    safe(getPlatformStats(), null),
    // Régions mises en avant : choisies chaque soir par la stratégie automatique (pages les plus consultées)
    safe(supabase.from("platform_settings").select("value").eq("key", "growth_public").maybeSingle(), { data: null }),
    // Besoins d'entreprises visibles par un visiteur : sinon les liens mènent à la publication
    safe(searchOpportunities(parseOpportunityFilters({ origine: "INTERNAL", tri: "recent" }), 6), { rows: [], total: 0, error: true as const }),
    // Entreprises de l'annuaire public (choix de chaque entreprise) : bande défilante des membres
    safe(getMemberCompanies(), []),
    // Preuve sociale : acheteurs publics actifs et activité récente des entreprises inscrites
    safe(getPublicActivity(), null),
  ]);
  const live = liveStats(stats);
  // Besoins publiés directement par des entreprises inscrites : mis en avant en tête de page (vrais besoins uniquement)
  const clientNeeds = needsRows.filter((o) => !o.is_demo).slice(0, 3);
  const featuredRegions = homeRegions(growth?.value ?? null);
  const openCount = Number(latest.total);
  // Nouvelles opportunités publiées ces dernières 24 h (chiffre réel)
  const { count: newToday } = await safe(
    supabase.from("opportunities").select("id", { count: "exact", head: true }).eq("status", "PUBLISHED").gte("created_at", dayAgo()),
    { count: null },
  );
  const preview = latest.rows.filter((o) => !o.is_demo || latest.rows.every((x) => x.is_demo));
  const families = groupSectors(sectors);
  const nf = (n: number) => n.toLocaleString("fr-FR");
  return (
    <>
      {sp.compte === "supprime" && (
        <div className="container-page pt-4">
          <Notice tone="success">Votre compte a été supprimé. Vos données personnelles ont été effacées.</Notice>
        </div>
      )}


      {/* En-tête : la promesse, la recherche et les vraies dernières annonces */}
      <section className="relative isolate bg-[linear-gradient(180deg,#e3f3ef_0%,#f3faf8_55%,#fff_100%)]">
        <div className="container-page pt-10 pb-12 sm:pt-16 sm:pb-16">
          <div className="grid items-start gap-10 lg:grid-cols-[1.1fr_0.9fr] lg:gap-14">
            <div className="lg:pt-4">
              <h1 className="text-[2.6rem] leading-[1.04] font-extrabold tracking-[-0.035em] text-navy sm:text-5xl xl:text-[3.7rem]">
                Les appels d&apos;offres de votre métier, chaque matin, <span className="text-teal-700">et l&apos;aide pour y répondre.</span>
              </h1>
              <p className="mt-6 max-w-xl text-lg leading-relaxed text-slate-700 sm:text-xl">
                Les appels d&apos;offres publics et les besoins d&apos;entreprises de votre métier, triés pour vous. Nous vous aidons à y répondre, et nous présentons votre entreprise à celles qui peuvent devenir vos clients.
              </p>
              <div className="mt-8 flex flex-col gap-3 sm:flex-row">
                <TrackedButtonLink cta="home_hero_inscription" href="/inscription" size="lg" className="sm:px-8">
                  Créer mon compte gratuit
                </TrackedButtonLink>
                <TrackedButtonLink cta="home_hero_besoin" href="/publier" size="lg" variant="outline">
                  Publier un besoin
                </TrackedButtonLink>
              </div>
              <p className="mt-4 text-sm text-slate-600">Gratuit · Sans carte bancaire · Des opportunités partout en France</p>
            </div>

            {preview.length > 0 && (
              <div className="overflow-hidden rounded-[1.75rem] bg-white shadow-[0_40px_80px_-40px_rgb(7_55_47/0.45)] ring-1 ring-pine/10">
                <div className="flex items-baseline justify-between gap-3 px-6 pt-6 pb-4">
                  <h2 id="apercu" className="text-xl font-bold">
                    Publiées récemment
                  </h2>
                  {newToday ? <p className="text-sm font-semibold text-teal-700">{nf(newToday)} nouvelles aujourd&apos;hui</p> : null}
                </div>
                <ul className="divide-y divide-slate-100">
                  {preview.map((o, i) => {
                    const by = o.origin === "EXTERNAL" ? buyerLabel(o.external_buyer_name) : o.company_name;
                    const deadline = deadlineLabel(o.response_deadline);
                    return (
                      <li key={o.id} className={i > 2 ? "hidden sm:block" : undefined}>
                        <Link href={`/opportunites/${o.id}`} className="group flex items-center gap-4 px-6 py-3.5 transition-colors hover:bg-teal-50/70">
                          <span className="min-w-0 flex-1">
                            <span className="block truncate font-semibold text-navy group-hover:text-teal-700">{offerTitle(o.title)}</span>
                            <span className="mt-0.5 block truncate text-sm text-slate-600">
                              {[by, o.city ?? (o.department_code ? `Dép. ${o.department_code}` : null)].filter(Boolean).join(" · ")}
                            </span>
                          </span>
                          {deadline && <span className="shrink-0 text-sm font-semibold text-navy">{deadline}</span>}
                        </Link>
                      </li>
                    );
                  })}
                </ul>
                <TrackedLink cta="home_apercu_opportunites" href="/opportunites" className="flex items-center justify-between bg-pine px-6 py-4 font-semibold text-white transition-colors hover:bg-teal-800">
                  Voir les {nf(openCount)} opportunités ouvertes <ArrowRight className="size-5" aria-hidden />
                </TrackedLink>
              </div>
            )}
          </div>

          <div className="mt-12">
            <SearchBar />
          </div>
          <nav aria-label="Opportunités par région" className="mt-5 flex flex-wrap gap-x-5 gap-y-2 text-[15px]">
            {[["france", "France entière"] as const, ...featuredRegions.map((slug) => [slug, REGIONS.find((r) => r.slug === slug)?.name ?? slug] as const)].map(([slug, label]) => (
              <Link key={slug} href={`/opportunites/${slug}`} className="font-medium text-slate-700 underline-offset-4 hover:text-teal-700 hover:underline">
                {label}
              </Link>
            ))}
          </nav>
          <div className="mt-6 flex flex-wrap gap-x-7 gap-y-3 border-t border-pine/10 pt-6 text-[15px]">
            {[
              { href: "/entreprises", label: "Je cherche un prestataire" },
              { href: "/fournisseurs", label: "Je propose mes services" },
              { href: "/ingenieurs-affaires", label: "Vous êtes ingénieur d'affaires ?", testId: "engineer-cta" },
            ].map((l) => (
              <Link key={l.href} href={l.href} data-testid={l.testId} className="group inline-flex items-center gap-2 font-semibold text-navy hover:text-teal-700">
                {l.label} <ArrowRight className="size-4 text-teal-700 transition group-hover:translate-x-0.5" aria-hidden />
              </Link>
            ))}
          </div>
        </div>
      </section>

      {/* Compteurs en direct (chiffres réels) et entreprises membres de l'annuaire */}
      {live ? <MemberProof initial={live} companies={memberCompanies} /> : <PlatformProof stats={stats} activity={activity} />}

      {/* Besoins publiés directement par des entreprises inscrites : mis en avant */}
      {clientNeeds.length > 0 && (
        <section className="cv-auto container-page pt-12 sm:pt-16" aria-labelledby="besoins-clients" data-testid="home-client-needs">
          <div className="rounded-3xl border-2 border-teal-200 bg-gradient-to-br from-teal-50 via-white to-sky p-5 shadow-sm sm:p-8">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <p className="flex items-center gap-2 text-sm font-semibold tracking-wide text-teal-700 uppercase">
                  <Handshake className="size-4" aria-hidden /> Besoins d&apos;entreprises
                </p>
                <h2 id="besoins-clients" className="mt-1 text-2xl font-extrabold sm:text-3xl">
                  Des entreprises cherchent un prestataire en ce moment
                </h2>
                <p className="mt-1 text-sm text-slate-600">Publiés directement sur LinkProB2B : répondez-leur sans intermédiaire.</p>
              </div>
              {Number(needsTotal) > clientNeeds.length && (
                <TrackedLink cta="home_besoins_clients_tous" href="/opportunites?origine=INTERNAL" className="inline-flex items-center gap-1 text-sm font-semibold text-teal-700 hover:underline">
                  Voir les {nf(Number(needsTotal))} besoins <ArrowRight className="size-4" aria-hidden />
                </TrackedLink>
              )}
            </div>
            <ul className="mt-6 grid grid-cols-1 gap-4 md:grid-cols-3">
              {clientNeeds.map((o) => {
                const deadline = deadlineLabel(o.response_deadline);
                const place = o.city ?? (o.department_code ? `Département ${o.department_code}` : null);
                return (
                  <li key={o.id} className="min-w-0">
                    <TrackedLink cta="home_besoin_client" href={`/opportunites/${o.id}`} className="group flex h-full min-w-0 flex-col rounded-2xl border border-slate-200 bg-white p-4 shadow-sm transition hover:border-teal-300 hover:shadow-md">
                      <span className="inline-flex w-fit items-center gap-1 rounded-full bg-teal-100 px-2 py-0.5 text-xs font-semibold text-teal-800">
                        <Building2 className="size-3.5" aria-hidden /> Besoin d&apos;entreprise
                      </span>
                      <span className="mt-2 line-clamp-3 font-semibold [overflow-wrap:anywhere] text-navy group-hover:text-teal-700">{offerTitle(o.title)}</span>
                      {o.company_name && <span className="mt-1 truncate text-sm text-slate-600">{o.company_name}</span>}
                      <span className="mt-auto flex flex-wrap gap-x-3 gap-y-1 pt-3 text-xs text-slate-600">
                        {place && (
                          <span className="inline-flex items-center gap-1">
                            <MapPin className="size-3.5" aria-hidden /> {place}
                          </span>
                        )}
                        {deadline && (
                          <span className="inline-flex items-center gap-1 font-medium text-navy">
                            <CalendarClock className="size-3.5" aria-hidden /> {deadline}
                          </span>
                        )}
                      </span>
                      <span className="mt-3 inline-flex items-center gap-1 text-sm font-semibold text-teal-700">
                        Voir le besoin et répondre <ArrowRight className="size-4" aria-hidden />
                      </span>
                    </TrackedLink>
                  </li>
                );
              })}
            </ul>
          </div>
        </section>
      )}

      {/* Le parcours complet : trouver, répondre, connaître le résultat (sans aller vérifier soi-même) */}
      <section className="cv-auto py-16 sm:py-24" aria-labelledby="du-debut-a-la-fin">
        <div className="container-page grid items-center gap-10 lg:grid-cols-2 lg:gap-16">
          <div>
            <h2 id="du-debut-a-la-fin" className="text-3xl leading-tight font-extrabold tracking-[-0.03em] text-navy sm:text-5xl">
              On vous suit jusqu&apos;au bout, même après le dépôt
            </h2>
            <ol className="mt-10">
              {[
                { title: "Les offres de votre métier", text: "Chaque matin, les nouveaux appels d'offres de votre métier et de votre zone, triés pour vous." },
                { title: "On vous guide pour répondre", text: "Puis-je répondre ? Quelles pièces fournir ? Où déposer ? Tout est expliqué simplement, étape par étape." },
                {
                  title: "On surveille le résultat pour vous",
                  text: "Après votre dépôt, LinkProB2B vérifie chaque jour si l'acheteur a publié l'attribution au BOAMP. Vous êtes prévenu par e-mail, et si c'est vous qui gagnez.",
                },
              ].map((step, i) => (
                <li key={step.title} className="grid grid-cols-[3rem_1fr] gap-x-4 border-t border-slate-200 py-6 last:pb-0">
                  <span aria-hidden className="font-heading text-3xl leading-none font-extrabold text-teal-700 tabular-nums">
                    {i + 1}
                  </span>
                  <div>
                    <h3 className="text-xl font-bold text-navy">{step.title}</h3>
                    <p className="mt-1.5 text-[17px] leading-relaxed text-slate-700">{step.text}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>
          {/* Spot de présentation (lecture automatique, musique activable) */}
          <div className="relative aspect-video overflow-hidden rounded-[1.75rem] bg-navy shadow-[0_40px_80px_-40px_rgb(7_55_47/0.6)]">
            <Image src="/media/spot-poster.webp" alt="" fill unoptimized sizes="(min-width: 1024px) 50vw, 100vw" className="object-cover" />
            <HeroVideo className="absolute inset-0 size-full object-cover" />
          </div>
        </div>
      </section>

      {/* Familles de métiers : chaque famille mène aux secteurs, puis aux opportunités */}
      <section className="cv-auto bg-canvas py-16 sm:py-24" aria-labelledby="familles">
        <div className="container-page">
          <div className="grid gap-4 lg:grid-cols-2 lg:items-end">
            <h2 id="familles" className="text-3xl leading-tight font-extrabold tracking-[-0.03em] sm:text-5xl">
              Trouvez les marchés de votre secteur
            </h2>
            <p className="max-w-xl text-lg text-slate-700">Choisissez votre famille de métiers, puis votre secteur : vous voyez aussitôt les opportunités ouvertes qui vous concernent.</p>
          </div>
          <ul className="mt-12 grid gap-x-6 gap-y-12 sm:grid-cols-2 lg:grid-cols-3">
            {families.map(({ family, sectors: list }) => (
              <li key={family.slug}>
                <SectorVisual family={family.slug} className="aspect-[16/9] rounded-[1.5rem]" />
                <h3 className="mt-5 text-2xl font-bold">{family.label}</h3>
                <ul className="mt-3 divide-y divide-slate-200">
                  {list.map((s) => (
                    <li key={s.slug}>
                      <Link href={`/opportunites/${s.slug}`} className="group flex items-center justify-between gap-3 py-2.5 text-[17px] font-medium text-slate-800 hover:text-teal-700">
                        {s.label}
                        <ArrowRight className="size-4 text-teal-700 transition group-hover:translate-x-1" aria-hidden />
                      </Link>
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* Dernières analyses de marché (liens simples) */}
      {analyses && analyses.length > 0 && (
        <section className="cv-auto container-page py-12 sm:py-16" aria-labelledby="analyses">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <h2 id="analyses" className="text-2xl font-extrabold sm:text-3xl">
              Analyses des marchés
            </h2>
            <Link href="/analyses" className="inline-flex items-center gap-1 text-sm font-semibold text-teal-700 hover:underline">
              Toutes les analyses <ArrowRight className="size-4" aria-hidden />
            </Link>
          </div>
          <ul className="mt-5 grid gap-3 sm:grid-cols-3">
            {analyses.map((a) => (
              <li key={a.slug}>
                <Link href={`/analyses/${a.slug}`} className="group block h-full rounded-2xl border border-slate-200 bg-white p-4 shadow-sm transition hover:-translate-y-0.5 hover:shadow-md">
                  {a.published_at && <p className="text-xs text-slate-500">{formatDate(a.published_at)}</p>}
                  <p className="mt-1 font-semibold text-navy group-hover:text-teal-700">{a.title}</p>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}




      <DirectoryShowcase />

      {/* Réseau et visibilité : après les marchés */}
      <div className="container-page py-10 sm:py-14">
        <VisibilityShowcase free={free} href="/inscription?suite=/dashboard/prospection" />
      </div>

      {/* Avis réels de membres (affichés à partir de 2 avis publiés, relus, avec accord) */}
      <Testimonials />

      {/* Lancement payant ouvert : les offres apparaissent sur l'accueil */}
      {trial.enabled && (
        <section aria-labelledby="offres" className="cv-auto container-page py-12 sm:py-16" data-testid="home-pricing">
          <p className="text-sm font-semibold tracking-wide text-teal-700 uppercase">Nos offres</p>
          <h2 id="offres" className="mt-1 text-2xl font-extrabold text-navy sm:text-3xl">
            {trial.days} jours pour l&apos;essayer, sans engagement
          </h2>
          <p className="mt-2 max-w-2xl text-slate-600">Rien n&apos;est débité avant la fin de l&apos;essai. Résiliable à tout moment depuis votre espace.</p>
          <PricingPlans launch={false} paidOpen trialDays={trial.days} className="mt-8" />
          <p className="mt-6 text-center text-sm">
            <Link href="/tarifs" className="font-semibold text-teal-700 hover:underline">
              Comparer les offres en détail
            </Link>
          </p>
        </section>
      )}

      {/* Appel à l'inscription */}
      <section className="cv-auto container-page py-16 sm:py-24">
        <div className="grid overflow-hidden rounded-[2rem] bg-pine text-white lg:grid-cols-[1.15fr_0.85fr]">
          <div className="px-6 py-12 sm:px-12 sm:py-16">
            <h2 className="text-3xl leading-tight font-extrabold tracking-[-0.03em] text-white sm:text-5xl">Votre prochaine opportunité commerciale commence ici</h2>
            <p className="mt-5 max-w-xl text-lg leading-relaxed text-teal-50">
              Créez votre profil gratuitement : secteur, zone et compétences. LinkProB2B vous recommande les opportunités correspondantes, vous alerte des
              nouvelles publications et vous aide à suivre vos démarches. Toutes les fonctionnalités sont gratuites pendant la phase de lancement, et le tarif fondateur est réservé aux membres qui le demandent avant l&apos;ouverture des offres payantes.
            </p>
            <div className="mt-8 flex flex-col gap-3 sm:flex-row">
              <TrackedButtonLink cta="home_final_inscription" href="/inscription" size="lg">
                Créer mon compte gratuit
              </TrackedButtonLink>
              <TrackedButtonLink cta="home_final_besoin" href="/publier" size="lg" variant="light">
                Publier un besoin
              </TrackedButtonLink>
            </div>
            <p className="mt-4 text-sm text-teal-50">Gratuit · Sans carte bancaire · Sans engagement</p>
          </div>
          <div className="relative min-h-64">
            <Image src="/images/illustrations/plans.webp" alt="" fill unoptimized sizes="(min-width: 1024px) 40vw, 100vw" className="object-cover" />
          </div>
        </div>
      </section>
    </>
  );
}
