import { Banknote, CalendarRange, ClipboardCheck, Layers, MapPinned } from "lucide-react";
import type { NoticeFacts } from "@/lib/notice-facts";

const nf = new Intl.NumberFormat("fr-FR");

/** « 16 mois », « 4 ans », « 1 an et demi ». */
export function durationLabel(months: number): string {
  if (months >= 12 && months % 12 === 0) return months === 12 ? "1 an" : `${months / 12} ans`;
  if (months === 18) return "1 an et demi";
  return `${months} mois`;
}

/** Coupe à la fin d'une phrase quand c'est possible, sinon à un mot entier. */
export function openingText(text: string, max: number): { shown: string; cut: boolean } {
  if (text.length <= max) return { shown: text, cut: false };
  const head = text.slice(0, max);
  const stop = Math.max(head.lastIndexOf(". "), head.lastIndexOf(".\n"), head.lastIndexOf(";\n"), head.lastIndexOf("\n"));
  const shown = stop > max * 0.5 ? head.slice(0, stop + 1).trim() : head.slice(0, head.lastIndexOf(" ")).trim();
  return { shown: shown.replace(/[,;:\s-]+$/, ""), cut: true };
}

/**
 * Ce que demande l'acheteur, lu dans l'avis officiel : description, durée, montant, lots. Le lien officiel,
 * le dossier, les critères de notation et les coordonnées restent dans l'offre complète (avec un compte).
 */
export function OfferFacts({ facts, summary, audience }: { facts: NoticeFacts | null; summary: string | null; audience?: string | null }) {
  const text = facts?.description ? openingText(facts.description, 900) : null;
  const chips = [
    facts?.months ? { icon: CalendarRange, label: "Durée", value: durationLabel(facts.months) } : null,
    facts?.amount ? { icon: Banknote, label: "Montant estimé par l'acheteur", value: `${nf.format(facts.amount)} €` } : null,
    facts && facts.lotsCount > 1 ? { icon: Layers, label: "Découpé en", value: `${facts.lotsCount} lots` } : null,
    facts?.visit ? { icon: MapPinned, label: "Visite du site", value: "Prévue" } : null,
  ].filter((x) => x !== null);
  if (!summary && !text && !chips.length && !facts?.lots.length) return null;
  const lots = facts?.lots.slice(0, 6) ?? [];
  const more = facts ? Math.max(0, Math.max(facts.lotsCount, facts.lots.length) - lots.length) : 0;
  return (
    <section aria-labelledby="demande" className="mt-6" data-testid="offer-facts">
      <h2 id="demande" className="flex items-center gap-2 text-lg font-bold text-navy">
        <ClipboardCheck className="size-5 text-teal-700" aria-hidden /> Ce que demande l&apos;acheteur
      </h2>
      {summary && <p className="mt-3 leading-relaxed font-medium text-navy">{summary}</p>}
      {text && (
        <div className="mt-3 space-y-2 leading-relaxed text-slate-700">
          {text.shown.split("\n").map((p, i) => (
            <p key={i}>{p}</p>
          ))}
          {text.cut && <p className="text-sm font-semibold text-slate-600">La suite est dans l&apos;offre complète.</p>}
        </div>
      )}
      {chips.length > 0 && (
        <dl className="mt-4 grid gap-3 sm:grid-cols-2">
          {chips.map((c) => (
            <div key={c.label} className="flex items-center gap-3 rounded-xl bg-slate-50 px-4 py-3 ring-1 ring-slate-200">
              <c.icon className="size-5 shrink-0 text-teal-700" aria-hidden />
              <div>
                <dt className="text-xs text-slate-600">{c.label}</dt>
                <dd className="font-bold text-navy">{c.value}</dd>
              </div>
            </div>
          ))}
        </dl>
      )}
      {lots.length > 1 && (
        <div className="mt-4">
          <h3 className="font-semibold text-navy">Les lots</h3>
          <ul className="mt-2 space-y-1.5 text-slate-700">
            {lots.map((l, i) => (
              <li key={i} className="flex gap-2">
                <span className="mt-2 size-1.5 shrink-0 rounded-full bg-teal" aria-hidden /> {l}
              </li>
            ))}
          </ul>
          {more > 0 && (
            <p className="mt-2 text-sm font-semibold text-slate-600">
              et {more} autre{more > 1 ? "s" : ""} lot{more > 1 ? "s" : ""}
            </p>
          )}
        </div>
      )}
      {audience && <p className="mt-4 rounded-xl bg-teal-50 px-4 py-3 text-sm font-semibold text-navy ring-1 ring-teal/30">{audience}</p>}
    </section>
  );
}
