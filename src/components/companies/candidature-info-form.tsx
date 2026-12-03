"use client";

import { useState, useTransition } from "react";
import { Check, Loader2 } from "lucide-react";
import { saveDcInfo, type DcInfoInput } from "@/app/actions/dc-info";
import { FIELDS } from "@/components/applications/dc-form";

/**
 * Fiche entreprise : informations facultatives qui pré-remplissent les DC1, DC2, la délégation et le mémoire.
 * Rien n'est obligatoire pour être inscrit ; on explique simplement le gain de temps.
 */
export function CandidatureInfoForm({ initial }: { initial: DcInfoInput }) {
  const [f, setF] = useState<DcInfoInput>(initial);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const all = FIELDS.flatMap((g) => g.fields);
  const filled = all.filter((x) => f[x.key]?.trim()).length;
  const set = (k: keyof DcInfoInput, v: string) => {
    setSaved(false);
    setF((x) => ({ ...x, [k]: v }));
  };
  const save = () =>
    start(async () => {
      setError(null);
      const r = await saveDcInfo(f);
      if (!r.ok) return setError(r.error);
      setSaved(true);
    });

  return (
    <div className="space-y-5 text-sm" data-testid="candidature-info">
      <div className="rounded-xl bg-sky px-3 py-2 text-navy ring-1 ring-slate-200">
        <p className="font-semibold">Facultatif, mais vous gagnerez beaucoup de temps.</p>
        <p className="mt-0.5 text-xs text-slate-600">
          Ces informations remplissent pour vous les formulaires officiels (DC1, DC2), la délégation de pouvoir et votre mémoire technique, à chaque appel d&apos;offres. Remplissez ce que vous
          avez sous la main ; le reste vous sera demandé au moment de candidater. Elles ne sont jamais affichées sur votre page publique.
        </p>
        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white">
          <div className="h-full rounded-full bg-teal-600 transition-all" style={{ width: `${Math.round((filled / all.length) * 100)}%` }} />
        </div>
        <p className="mt-1 text-xs font-semibold text-teal-800">
          {filled} / {all.length} informations remplies
        </p>
      </div>
      {FIELDS.map((g) => (
        <fieldset key={g.title}>
          <legend className="font-semibold text-navy">{g.title.replace(/ · .*/, "")}</legend>
          <div className="mt-2 grid gap-3 sm:grid-cols-2">
            {g.fields.map((x) => (
              <label key={x.key} className={`block text-xs font-semibold text-slate-600 ${x.long || x.choice ? "sm:col-span-2" : ""}`}>
                {x.label}
                {x.choice ? (
                  <span className="mt-1 flex gap-2" role="radiogroup">
                    {x.choice.map((o) => (
                      <button key={o} type="button" role="radio" aria-checked={f[x.key] === o} onClick={() => set(x.key, f[x.key] === o ? "" : o)} className={`rounded-xl px-4 py-2 text-sm font-semibold ring-1 ${f[x.key] === o ? "bg-teal-600 text-white ring-teal-600" : "bg-white text-navy ring-slate-300"}`}>
                        {o}
                      </button>
                    ))}
                  </span>
                ) : x.long ? (
                  <textarea rows={3} className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-normal outline-none focus:border-teal-600" value={f[x.key] ?? ""} onChange={(e) => set(x.key, e.target.value)} />
                ) : (
                  <input className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-normal outline-none focus:border-teal-600" value={f[x.key] ?? ""} onChange={(e) => set(x.key, e.target.value)} data-testid={`ci-${x.key}`} />
                )}
                {x.hint && <span className="mt-0.5 block font-normal text-slate-500">{x.hint}</span>}
              </label>
            ))}
          </div>
        </fieldset>
      ))}
      {error && <p className="font-semibold text-rose-700">{error}</p>}
      <div className="flex items-center gap-3">
        <button type="button" disabled={pending} onClick={save} className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 px-4 py-2.5 font-semibold text-white disabled:opacity-60" data-testid="ci-save">
          {pending && <Loader2 className="size-4 animate-spin" aria-hidden />} Enregistrer
        </button>
        {saved && (
          <span className="flex items-center gap-1 font-semibold text-teal-800">
            <Check className="size-4" aria-hidden /> Enregistré : vos prochaines candidatures seront pré-remplies.
          </span>
        )}
      </div>
    </div>
  );
}
