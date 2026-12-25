import Link from "next/link";
import { ArrowRight, Check } from "lucide-react";

export type Step = { done: boolean; label: string; hint: string; href: string; cta: string };

/** « Pour bien démarrer » : étapes d'activation, cochées selon les données réelles du compte. */
export function GettingStarted({ steps }: { steps: Step[] }) {
  const done = steps.filter((s) => s.done).length;
  if (done === steps.length) return null;
  const pct = Math.round((done / steps.length) * 100);
  const next = steps.find((s) => !s.done);
  return (
    <section aria-labelledby="demarrer" className="rounded-[1.5rem] bg-white p-6 ring-1 ring-slate-200" data-testid="getting-started">
      <h2 id="demarrer" className="text-lg font-bold text-navy">
        Pour bien démarrer
      </h2>
      <div className="mt-3 h-2 overflow-hidden rounded-full bg-slate-100" role="img" aria-label={`${done} étapes terminées sur ${steps.length}`}>
        <div className="h-full rounded-full bg-teal-600" style={{ width: `${pct}%` }} />
      </div>
      <p className="mt-2 text-sm text-slate-600">
        {done} / {steps.length} étapes · plus votre profil est complet, plus les offres proposées sont justes.
      </p>
      <ol className="mt-4 divide-y divide-slate-100">
        {steps.map((s) => (
          <li key={s.label} className="flex items-start gap-3 py-3">
            {s.done ? (
              <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-teal-600 text-white" role="img" aria-label="Fait">
                <Check className="size-3.5" />
              </span>
            ) : (
              <span className="mt-0.5 size-5 shrink-0 rounded-full border-2 border-slate-300" role="img" aria-label="À faire" />
            )}
            <span className="min-w-0 text-[15px]">
              {s.done ? (
                <span className="text-slate-600">{s.label}</span>
              ) : (
                <Link href={s.href} className="font-semibold text-navy underline-offset-4 hover:text-teal-700 hover:underline">
                  {s.label}
                </Link>
              )}
              {s === next && <span className="mt-0.5 block text-sm text-slate-600">{s.hint}</span>}
            </span>
          </li>
        ))}
      </ol>
      {next && (
        <Link href={next.href} className="mt-3 inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-navy px-4 text-sm font-semibold text-white transition-colors hover:bg-teal-800">
          {next.cta} <ArrowRight className="size-4" aria-hidden />
        </Link>
      )}
    </section>
  );
}
