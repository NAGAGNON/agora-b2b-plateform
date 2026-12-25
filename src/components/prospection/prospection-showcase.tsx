import Link from "next/link";
import { ArrowRight, BarChart3, Building2, MailCheck, MessageSquareText, Target, Eye, Sparkles } from "lucide-react";
import { cn } from "@/lib/cn";

const STEPS = [
  { icon: Target, title: "Vous choisissez votre cible", text: "Métier, région, taille : les entreprises que vous voulez comme clients." },
  { icon: MailCheck, title: "On vous présente chaque jour", text: "20, 50 ou 100 entreprises de votre cible découvrent votre entreprise par e-mail, chaque jour. Jamais deux fois la même." },
  { icon: Eye, title: "Vous voyez qui s'intéresse", text: "Qui a reçu l'e-mail, qui a ouvert votre fiche, qui demande une mise en relation." },
  { icon: MessageSquareText, title: "Les réponses arrivent chez vous", text: "Les entreprises intéressées vous écrivent directement, sans avoir à créer de compte." },
] as const;

/** Petite illustration du tableau de bord (sans chiffres : uniquement les étapes suivies). */
function Preview() {
  const rows = [
    { label: "E-mails envoyés", w: "100%", color: "bg-teal-500" },
    { label: "Ont ouvert votre fiche", w: "45%", color: "bg-sky-500" },
    { label: "Demandent une mise en relation", w: "26%", color: "bg-violet-500" },
    { label: "Vous ont écrit", w: "14%", color: "bg-rose-500" },
  ];
  return (
    <div aria-hidden className="relative rounded-3xl bg-white/95 p-5 text-navy shadow-2xl ring-1 ring-white/40">
      <div className="mb-4 flex items-center gap-2">
        <span className="grid size-8 place-items-center rounded-lg bg-navy text-white"><BarChart3 className="size-4" /></span>
        <p className="text-sm font-bold">Votre suivi, jour après jour</p>
      </div>
      <svg viewBox="0 0 300 80" className="mb-4 h-20 w-full">
        <defs>
          <linearGradient id="ps-g" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor="#14b8a6" stopOpacity="0.25" />
            <stop offset="100%" stopColor="#14b8a6" stopOpacity="0" />
          </linearGradient>
        </defs>
        <polygon points="0,80 0,62 40,55 80,58 120,40 160,44 200,28 240,30 300,12 300,80" fill="url(#ps-g)" />
        <polyline points="0,62 40,55 80,58 120,40 160,44 200,28 240,30 300,12" fill="none" stroke="#14b8a6" strokeWidth="2.5" strokeLinejoin="round" />
        <polyline points="0,74 40,70 80,71 120,62 160,64 200,55 240,56 300,46" fill="none" stroke="#8b5cf6" strokeWidth="2" strokeLinejoin="round" />
      </svg>
      <ul className="space-y-2.5">
        {rows.map((r) => (
          <li key={r.label}>
            <p className="mb-1 text-xs font-semibold text-slate-600">{r.label}</p>
            <div className="h-2.5 overflow-hidden rounded-full bg-slate-100">
              <div className={cn("h-full rounded-full", r.color)} style={{ width: r.w }} />
            </div>
          </li>
        ))}
      </ul>
      <div className="mt-4 flex items-center gap-2 rounded-xl bg-teal-50 px-3 py-2 text-xs font-semibold text-teal-800">
        <Building2 className="size-4" /> Liste des entreprises contactées, avec leur réaction
      </div>
    </div>
  );
}

/**
 * Présentation de l'offre « Prospection & visibilité » : sur l'accueil (visiteurs) et dans l'espace membre.
 */
export function ProspectionShowcase({ variant, free, href, cta }: { variant: "home" | "dashboard"; free: boolean; href: string; cta: string }) {
  const home = variant === "home";
  return (
    <section
      aria-labelledby={`prospection-${variant}`}
      data-testid={`prospection-showcase-${variant}`}
      className={cn("relative overflow-hidden bg-gradient-to-br from-navy via-navy-900 to-violet-900 text-white", home ? "rounded-[2rem] px-5 py-10 sm:px-10 sm:py-14" : "rounded-3xl p-5 sm:p-8")}
    >
      <div aria-hidden className="pointer-events-none absolute -top-24 -right-24 size-72 rounded-full bg-teal/20 blur-3xl" />
      <div aria-hidden className="pointer-events-none absolute -bottom-24 -left-16 size-72 rounded-full bg-violet-500/20 blur-3xl" />
      <div className="relative grid min-w-0 items-center gap-8 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
        <div className="min-w-0">
          <p className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1 text-xs font-bold tracking-wide text-teal-200 uppercase ring-1 ring-white/15">
            <Sparkles className="size-3.5" aria-hidden /> Nouveau · Prospection &amp; visibilité
          </p>
          <h2 id={`prospection-${variant}`} className={cn("mt-4 font-heading font-extrabold text-white", home ? "text-3xl sm:text-4xl" : "text-2xl sm:text-3xl")}>
            Trouvez vos prochains clients, sans faire de prospection vous-même
          </h2>
          <p className="mt-3 max-w-2xl text-slate-300">
            Choisissez les entreprises que vous voulez toucher. Chaque jour, LinkProB2B présente votre entreprise à 20, 50 ou 100 d&apos;entre elles, et vous suivez tout depuis un tableau de bord clair.
          </p>
          <ol className="mt-6 grid gap-3 sm:grid-cols-2">
            {STEPS.map((s, i) => (
              <li key={s.title} className="flex gap-3 rounded-2xl bg-white/5 p-3.5 ring-1 ring-white/10">
                <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-teal text-navy">
                  <s.icon className="size-4.5" aria-hidden />
                </span>
                <span className="min-w-0">
                  <strong className="block text-sm">
                    {i + 1}. {s.title}
                  </strong>
                  <span className="text-sm text-slate-300">{s.text}</span>
                </span>
              </li>
            ))}
          </ol>
          <div className="mt-7 flex flex-wrap items-center gap-4">
            <Link
              href={href}
              className="btn-shine inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-teal to-cyan-400 px-6 py-3 font-bold text-navy shadow-lg transition hover:-translate-y-px hover:shadow-xl"
            >
              {cta} <ArrowRight className="size-4" aria-hidden />
            </Link>
            {free && <span className="text-sm font-semibold text-teal-200">Gratuit pour le moment, pendant la phase de lancement</span>}
          </div>
        </div>
        <div className="min-w-0">
          <Preview />
        </div>
      </div>
    </section>
  );
}
