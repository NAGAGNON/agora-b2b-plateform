import Link from "next/link";
import { ArrowRight, Building2, CalendarDays, Handshake, Lock, MailCheck, MapPin, Search, Trophy } from "lucide-react";
import { JsonLd, breadcrumbLd } from "@/components/json-ld";
import { DEPARTMENT_NAMES } from "@/lib/departments";
import type { SubcontractWinner } from "@/lib/queries/subcontract";


/** Bandeau des pages publiques Sous-traitance, dans la direction artistique LinkPro. */
export function SubcontractHero({ eyebrow, title, accent, intro, stats, cta }: { eyebrow: string; title: string; accent: string; intro: string; stats?: { icon: "building" | "trophy" | "mail"; value: number; label: string }[]; cta: string }) {
  const icons = { building: Building2, trophy: Trophy, mail: MailCheck };
  return (
    <section className="relative overflow-hidden bg-gradient-to-br from-navy via-navy-700 to-petrol text-white">
      <div aria-hidden className="pointer-events-none absolute -top-32 -right-20 size-96 animate-aurora rounded-full bg-teal/30 blur-3xl" />
      <div aria-hidden className="pointer-events-none absolute -bottom-40 left-0 size-80 animate-aurora rounded-full bg-electric/25 blur-3xl" />
      <div className="container-page relative py-14 sm:py-20">
        <p className="animate-rise text-xs font-bold tracking-[0.2em] text-teal-300 uppercase">{eyebrow}</p>
        <h1 className="mt-3 max-w-3xl animate-rise text-3xl leading-tight font-extrabold sm:text-5xl">
          {title} <span className="bg-gradient-to-r from-teal-300 to-glow bg-clip-text text-transparent">{accent}</span>
        </h1>
        <p className="mt-4 max-w-2xl animate-rise text-base text-white/80 sm:text-lg">{intro}</p>
        <div className="mt-7 flex flex-wrap gap-3">
          <Link href={cta} className="group inline-flex items-center gap-2 rounded-2xl bg-teal px-5 py-3 font-bold text-navy shadow-lg shadow-teal/30 transition duration-200 hover:-translate-y-0.5 hover:bg-teal-400">
            Proposer mes services <ArrowRight className="size-4 transition group-hover:translate-x-1" aria-hidden />
          </Link>
          <Link href="/inscription" className="inline-flex items-center gap-2 rounded-2xl px-5 py-3 font-semibold text-white ring-1 ring-white/30 transition hover:bg-white/10">
            Créer un compte gratuit
          </Link>
        </div>
        {stats && (
          <dl className="mt-10 grid max-w-2xl grid-cols-3 gap-3">
            {stats.map(({ icon, value, label }) => {
              const Icon = icons[icon];
              return (
                <div key={label} className="rounded-2xl bg-white/10 p-3 ring-1 ring-white/15 backdrop-blur sm:p-4">
                  <Icon className="size-4 text-teal-300" aria-hidden />
                  <dd className="mt-2 text-2xl font-extrabold tabular-nums sm:text-3xl">{value}</dd>
                  <dt className="text-xs text-white/70 sm:text-sm">{label}</dt>
                </div>
              );
            })}
          </dl>
        )}
      </div>
    </section>
  );
}

/** Comment ça marche : trois étapes. */
export function SubcontractSteps() {
  const steps = [
    { icon: Search, title: "Repérez", text: "Les entreprises qui viennent de gagner un marché public près de chez vous, d'après les avis officiels." },
    { icon: Handshake, title: "Proposez", text: "Appelez-les, écrivez-leur avec un message prêt, ou laissez LinkPro les contacter pour vous." },
    { icon: Trophy, title: "Travaillez", text: "Intervenez en sous-traitance sur leurs chantiers, sans répondre vous-même à l'appel d'offres." },
  ];
  return (
    <section aria-labelledby="etapes" className="grid gap-4 sm:grid-cols-3">
      <h2 id="etapes" className="sr-only">Comment ça marche</h2>
      {steps.map(({ icon: Icon, title, text }, i) => (
        <div key={title} style={{ animationDelay: `${i * 90}ms` }} className="animate-rise rounded-3xl bg-white p-6 shadow-sm ring-1 ring-slate-200 transition duration-300 hover:-translate-y-1 hover:shadow-xl hover:shadow-navy/10">
          <span className="flex size-11 items-center justify-center rounded-2xl bg-gradient-to-br from-teal to-electric text-white shadow-lg shadow-teal/25">
            <Icon className="size-5" aria-hidden />
          </span>
          <p className="mt-4 text-xs font-bold tracking-wide text-teal-700 uppercase">Étape {i + 1}</p>
          <h3 className="mt-1 text-lg font-bold text-navy">{title}</h3>
          <p className="mt-1 text-sm text-slate-600">{text}</p>
        </div>
      ))}
    </section>
  );
}

/**
 * Aperçu public : on montre qu'il y a des entreprises et des marchés, sans révéler qui. Le nom des
 * entreprises n'est jamais envoyé au navigateur (texte de remplacement flouté) ; l'objet du marché est
 * tronqué. Tout le détail est réservé aux membres connectés.
 */
export function PublicWinnerTeaser({ winners, cta }: { winners: SubcontractWinner[]; cta: string }) {
  const shown = winners.slice(0, 6);
  const words = (t: string, n: number) => {
    const w = t.split(/\s+/);
    return w.length > n ? `${w.slice(0, n).join(" ")}…` : t;
  };
  return (
    <div className="relative" data-testid="public-subcontract-list">
      <ul className="grid gap-4 lg:grid-cols-2" aria-hidden>
        {shown.map((w, i) => (
          <li key={i} style={{ animationDelay: `${i * 70}ms` }} className="flex animate-rise flex-col rounded-3xl bg-white p-5 shadow-sm ring-1 ring-slate-200">
            <div className="flex items-start gap-3">
              <span className="flex size-12 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-teal to-electric text-white shadow-lg shadow-teal/25">
                <Lock className="size-5" />
              </span>
              <div className="min-w-0 flex-1 select-none">
                <p className="font-bold text-navy blur-[6px]">{"Entreprise titulaire".slice(0, 12 + (i % 3) * 4)}</p>
                <div className="mt-1 flex flex-wrap gap-1.5">
                  <span className="inline-flex items-center gap-1 rounded-full bg-teal-50 px-2.5 py-0.5 text-xs font-bold text-teal-800 ring-1 ring-teal/25">
                    <Trophy className="size-3" /> {w.count} marché{w.count > 1 ? "s" : ""}
                  </span>
                  {w.reachable && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-sky px-2.5 py-0.5 text-xs font-bold text-petrol ring-1 ring-electric/20">
                      <MailCheck className="size-3" /> Joignable
                    </span>
                  )}
                </div>
              </div>
            </div>
            <div className="mt-4 rounded-2xl bg-canvas p-3.5">
              <p className="text-[11px] font-bold tracking-wide text-slate-400 uppercase">Dernier marché gagné</p>
              <p className="mt-1 text-sm font-medium text-slate-700">{words(w.last.title, 4)}</p>
              <p className="mt-2 flex items-center gap-1 text-xs text-slate-500">
                <CalendarDays className="size-3" /> {new Date(w.last.date).toLocaleDateString("fr-FR", { month: "long", year: "numeric" })}
              </p>
            </div>
          </li>
        ))}
      </ul>
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-2/3 bg-gradient-to-b from-transparent via-canvas/85 to-canvas" />
      <div className="relative -mt-24 flex justify-center px-4">
        <div className="max-w-xl animate-pop rounded-3xl bg-gradient-to-br from-navy via-navy-700 to-petrol p-6 text-center text-white shadow-2xl shadow-navy/30 sm:p-8">
          <span className="mx-auto flex size-12 items-center justify-center rounded-2xl bg-white/10 ring-1 ring-white/20">
            <Lock className="size-6 text-teal-300" aria-hidden />
          </span>
          <p className="mt-4 text-xl font-extrabold">{winners.length} entreprises à découvrir</p>
          <p className="mt-2 text-sm text-white/80">
            Leur nom, leurs marchés gagnés, leurs coordonnées et la prise de contact sont réservés aux membres. Créez votre compte gratuit en 1 minute.
          </p>
          <div className="mt-5 flex flex-wrap justify-center gap-3">
            <Link href="/inscription" className="group inline-flex items-center gap-2 rounded-2xl bg-teal px-5 py-3 font-bold text-navy shadow-lg shadow-teal/30 transition hover:-translate-y-0.5 hover:bg-teal-400">
              Créer mon compte gratuit <ArrowRight className="size-4 transition group-hover:translate-x-1" aria-hidden />
            </Link>
            <Link href={cta} className="inline-flex items-center rounded-2xl px-5 py-3 font-semibold text-white ring-1 ring-white/30 transition hover:bg-white/10">
              J&apos;ai déjà un compte
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}

/** Grille des départements (liens internes pour Google et les visiteurs). */
export function DepartmentGrid({ departments, current }: { departments: { dep: string; winners: number }[]; current?: string }) {
  return (
    <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4" data-testid="subcontract-departments">
      {departments.map((d, i) => (
        <li key={d.dep} style={{ animationDelay: `${Math.min(i, 20) * 25}ms` }} className="animate-rise">
          <Link
            href={`/sous-traitance/${d.dep}`}
            aria-current={d.dep === current ? "page" : undefined}
            className="group flex items-center justify-between gap-2 rounded-2xl bg-white px-3.5 py-3 text-sm ring-1 ring-slate-200 transition duration-200 hover:-translate-y-0.5 hover:shadow-md hover:ring-teal/50 aria-[current=page]:bg-navy aria-[current=page]:text-white"
          >
            <span className="flex min-w-0 items-center gap-2">
              <MapPin className="size-3.5 shrink-0 text-teal-600" aria-hidden />
              <span className="truncate font-semibold">{d.dep} · {DEPARTMENT_NAMES[d.dep] ?? d.dep}</span>
            </span>
            <span className="shrink-0 rounded-full bg-teal-50 px-2 py-0.5 text-xs font-bold text-teal-800">{d.winners}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

export { JsonLd, breadcrumbLd };
