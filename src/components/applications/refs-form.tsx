"use client";

import { useEffect, useState, useTransition } from "react";
import { Check, Download, Loader2, Plus, Trash2, X } from "lucide-react";
import { saveReferencesList } from "@/app/actions/dc-info";
import { readRefs, refsDocument, refsMissing, type RefLine } from "@/lib/references-list";
import { SignaturePad } from "@/components/applications/dc-form";

type Loaded = { company: { name: string; siret?: string | null; city: string | null; signatory_name?: string | null; signatory_role?: string | null }; tender: { title: string; buyer: string | null; reference: string | null }; refs: unknown };

/** Liste des principales prestations des 3 dernières années : remplir, aperçu, téléchargement si complet. */
export function RefsForm({ id, onClose }: { id: string; onClose: () => void }) {
  const [base, setBase] = useState<Loaded | null>(null);
  const [failed, setFailed] = useState(false);
  const [lines, setLines] = useState<RefLine[]>(readRefs(null));
  const [step, setStep] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [sig, setSig] = useState<string | null>(null);

  useEffect(() => {
    fetch(`/api/opportunites/${id}/dc?format=json`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((d: Loaded) => {
        setBase(d);
        setLines(readRefs(d.refs));
      })
      .catch(() => setFailed(true));
  }, [id]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
    };
  }, [onClose]);

  const missing = refsMissing(lines);
  const date = new Date().toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" });
  const doc = () =>
    base
      ? refsDocument(lines, { name: base.company.name, siret: base.company.siret ?? null, city: base.company.city }, base.tender, {
          name: base.company.signatory_name,
          role: base.company.signatory_role,
          place: base.company.city,
          date,
          signature: sig,
        })
      : "";
  const set = (i: number, p: Partial<RefLine>) => setLines((x) => x.map((l, j) => (j === i ? { ...l, ...p } : l)));
  const input = "w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-teal-600";
  const save = () =>
    start(async () => {
      setError(null);
      const r = await saveReferencesList(lines);
      if (!r.ok) return setError(r.error);
      setStep(1);
    });
  const pdf = () => {
    const w = window.open("", "_blank");
    if (!w) return setError("Votre navigateur a bloqué la fenêtre : autorisez les fenêtres pour ce site, puis recommencez.");
    w.document.open();
    w.document.write(doc().replace("</head>", "<style>@page{size:A4;margin:16mm}</style><script>window.onload=function(){setTimeout(function(){window.print()},300)}</script></head>"));
    w.document.close();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-navy/50 sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-label="Liste de mes prestations" data-testid="refs-form">
      <div className="flex max-h-[100dvh] w-full max-w-3xl flex-col overflow-hidden bg-white shadow-2xl sm:max-h-[92vh] sm:rounded-3xl">
        <div className="flex items-start justify-between gap-3 border-b border-slate-100 px-5 py-4">
          <div>
            <p className="font-heading text-lg font-bold text-navy">Liste de mes principales prestations</p>
            <p className="text-xs text-slate-500">Les 3 dernières années : montant, date et client. Votre déclaration suffit ; gardez les attestations de vos clients si l&apos;acheteur les demande.</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Fermer" className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100">
            <X className="size-5" aria-hidden />
          </button>
        </div>
        <div className="flex-1 space-y-3 overflow-y-auto px-5 py-4 text-sm">
          {failed ? (
            <p className="text-rose-700">Impossible de charger vos informations. Rechargez la page et réessayez.</p>
          ) : !base ? (
            <p className="flex items-center gap-2 text-slate-500">
              <Loader2 className="size-4 animate-spin" aria-hidden /> Chargement…
            </p>
          ) : step === 0 ? (
            <>
              {lines.map((l, i) => (
                <div key={i} className="grid gap-2 rounded-xl bg-slate-50 p-2 sm:grid-cols-[5rem_1.3fr_7rem_1.6fr_7rem_auto]">
                  <input className={input} placeholder="Année" inputMode="numeric" value={l.year} onChange={(e) => set(i, { year: e.target.value })} data-testid={`ref-year-${i}`} />
                  <input className={input} placeholder="Client (destinataire)" value={l.client} onChange={(e) => set(i, { client: e.target.value })} data-testid={`ref-client-${i}`} />
                  <select className={input} value={l.kind} onChange={(e) => set(i, { kind: e.target.value as RefLine["kind"] })} data-testid={`ref-kind-${i}`}>
                    <option value="">Public / privé</option>
                    <option value="public">Public</option>
                    <option value="privé">Privé</option>
                  </select>
                  <input className={input} placeholder="Nature de la prestation" value={l.service} onChange={(e) => set(i, { service: e.target.value })} data-testid={`ref-service-${i}`} />
                  <input className={input} placeholder="Montant HT" value={l.amount} onChange={(e) => set(i, { amount: e.target.value })} data-testid={`ref-amount-${i}`} />
                  {lines.length > 1 && (
                    <button type="button" onClick={() => setLines((x) => x.filter((_, j) => j !== i))} aria-label="Retirer la ligne" className="rounded-lg p-2 text-slate-400 hover:text-rose-600">
                      <Trash2 className="size-4" aria-hidden />
                    </button>
                  )}
                </div>
              ))}
              <button type="button" onClick={() => setLines((x) => [...x, { year: "", client: "", kind: "", service: "", amount: "" }])} className="inline-flex items-center gap-1 font-semibold text-teal-700">
                <Plus className="size-4" aria-hidden /> Ajouter une prestation
              </button>
            </>
          ) : (
            <>
              {missing.length ? (
                <div className="rounded-xl bg-rose-50 p-3 text-rose-900 ring-1 ring-rose-200" data-testid="refs-missing">
                  <p className="font-semibold">Il manque :</p>
                  <ul className="mt-1 list-disc pl-5">
                    {missing.map((m) => (
                      <li key={m}>{m}</li>
                    ))}
                  </ul>
                </div>
              ) : (
                <p className="flex items-center gap-2 font-semibold text-teal-800">
                  <Check className="size-4" aria-hidden /> Votre liste est prête.
                </p>
              )}
              <div>
                <p className="font-semibold text-navy">Votre signature (facultative)</p>
                <SignaturePad value={sig} onChange={setSig} />
              </div>
              <iframe title="Aperçu de la liste" srcDoc={doc()} sandbox="" className="h-96 w-full rounded-xl bg-white ring-1 ring-slate-200" />
            </>
          )}
          {error && <p className="font-semibold text-rose-700">{error}</p>}
        </div>
        {base && (
          <div className="flex items-center justify-between gap-3 border-t border-slate-100 px-5 py-3">
            {step > 0 ? (
              <button type="button" onClick={() => setStep(0)} className="text-sm font-semibold text-slate-500 hover:text-navy">
                ← Modifier
              </button>
            ) : (
              <span />
            )}
            {step === 0 ? (
              <button type="button" disabled={pending} onClick={save} className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-60" data-testid="refs-next">
                {pending && <Loader2 className="size-4 animate-spin" aria-hidden />} Enregistrer et voir l&apos;aperçu
              </button>
            ) : (
              <button type="button" disabled={missing.length > 0} onClick={pdf} className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50" data-testid="refs-download">
                <Download className="size-4" aria-hidden /> Télécharger en PDF
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
