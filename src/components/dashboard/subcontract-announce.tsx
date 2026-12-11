import Link from "next/link";
import { ArrowRight, Handshake, Mail, Phone, Send, Sparkles } from "lucide-react";

/** Annonce « Nouveau : la sous-traitance » du tableau de bord (affichée une semaine). */
export function SubcontractAnnounce() {
  const points = [
    { icon: Handshake, text: "Les entreprises qui gagnent des marchés publics près de chez vous" },
    { icon: Phone, text: "Appelez-les ou écrivez-leur avec un message déjà prêt" },
    { icon: Send, text: "Ou laissez LinkPro les contacter pour vous" },
  ];
  return (
    <section
      aria-labelledby="annonce-sous-traitance"
      className="relative animate-rise overflow-hidden rounded-3xl bg-gradient-to-br from-navy via-navy-700 to-petrol p-6 text-white shadow-xl shadow-navy/20 sm:p-8"
      data-testid="subcontract-announce"
    >
      <div aria-hidden className="pointer-events-none absolute -top-24 -right-20 size-72 animate-aurora rounded-full bg-teal/30 blur-3xl" />
      <div aria-hidden className="pointer-events-none absolute -bottom-28 left-1/3 size-64 animate-aurora rounded-full bg-electric/25 blur-3xl" />
      <div className="relative grid gap-6 lg:grid-cols-[1fr_auto] lg:items-center">
        <div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-teal/20 px-3 py-1 text-xs font-bold tracking-wide text-teal-300 uppercase ring-1 ring-teal/40">
            <Sparkles className="size-3.5 animate-pulse" aria-hidden /> Nouveau sur LinkPro
          </span>
          <h2 id="annonce-sous-traitance" className="mt-3 text-2xl leading-tight font-extrabold text-white sm:text-3xl">
            Un marché trop gros pour vous ? <span className="text-gradient">Devenez sous-traitant.</span>
          </h2>
          <ul className="mt-5 grid gap-2.5 sm:grid-cols-3">
            {points.map(({ icon: Icon, text }, i) => (
              <li key={text} style={{ animationDelay: `${150 + i * 90}ms` }} className="flex animate-rise items-start gap-2.5 rounded-2xl bg-white/10 p-3 text-sm text-white/90 ring-1 ring-white/15 backdrop-blur">
                <span className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-teal to-electric shadow-lg shadow-teal/30">
                  <Icon className="size-4 text-white" aria-hidden />
                </span>
                {text}
              </li>
            ))}
          </ul>
        </div>
        <Link
          href="/dashboard/sous-traitance"
          className="group inline-flex items-center justify-center gap-2 rounded-2xl bg-teal px-6 py-4 text-base font-bold text-navy shadow-lg shadow-teal/30 transition duration-200 hover:-translate-y-0.5 hover:bg-teal-400"
        >
          <Mail className="size-5" aria-hidden /> Voir les entreprises
          <ArrowRight className="size-5 transition group-hover:translate-x-1" aria-hidden />
        </Link>
      </div>
    </section>
  );
}
