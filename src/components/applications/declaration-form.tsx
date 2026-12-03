"use client";

import { useEffect, useState } from "react";
import { Check, Download, Loader2, Plus, Trash2, X } from "lucide-react";
import { markDocumentMade } from "@/app/actions/applications";
import { DECL, declDocument, declMissing, readRows, type DeclKind, type DeclRow } from "@/lib/declarations";
import { SignaturePad } from "@/components/applications/dc-form";

type Loaded = { company: { name: string; siret?: string | null; city: string | null; signatory_name?: string | null; signatory_role?: string | null }; tender: { title: string; buyer: string | null; reference: string | null } };

/** Effectif, matériel ou chiffre d'affaires : la personne remplit un petit tableau, on met en page, PDF. Gardé sur cet appareil pour la prochaine fois. */
export function DeclarationForm({ id, kind, onClose }: { id: string; kind: DeclKind; onClose: () => void }) {
  const d = DECL[kind];
  const store = `lp-decl-${kind}`;
  const [base, setBase] = useState<Loaded | null>(null);
  const [failed, setFailed] = useState(false);
  const [rows, setRows] = useState<DeclRow[]>(() => {
    try {
      return readRows(kind, typeof window === "undefined" ? null : JSON.parse(window.localStorage.getItem(store) ?? "null"));
    } catch {
      return readRows(kind, null);
    }
  });
  const [step, setStep] = useState(0);
  const [sig, setSig] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch(`/api/opportunites/${id}/dc?format=json`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((x: Loaded) => setBase(x))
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

  const missing = declMissing(kind, rows);
  const date = new Date().toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" });
  const doc = () =>
    base ? declDocument(kind, rows, { name: base.company.name, siret: base.company.siret ?? null, city: base.company.city }, base.tender, { name: base.company.signatory_name, role: base.company.signatory_role, place: base.company.city, date, signature: sig }) : "";
  const set = (i: number, p: Partial<DeclRow>) => setRows((x) => x.map((l, j) => (j === i ? { ...l, ...p } : l)));
  const input = "w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-teal-600";
  const next = () => {
    try {
      window.localStorage.setItem(store, JSON.stringify(rows));
    } catch {}
    setStep(1);
  };
  const pdf = () => {
    const w = window.open("", "_blank");
    if (!w) return setError("Votre navigateur a bloqué la fenêtre : autorisez les fenêtres pour ce site, puis recommencez.");
    w.document.open();
    w.document.write(doc().replace("</head>", "<style>@page{size:A4;margin:16mm}</style><script>window.onload=function(){setTimeout(function(){window.print()},300)}</script></head>"));
    w.document.close();
    void markDocumentMade(id, kind).catch(() => undefined);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-navy/50 sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-label={d.title} data-testid={`decl-form-${kind}`}>
      <div className="flex max-h-[100dvh] w-full max-w-2xl flex-col overflow-hidden bg-white shadow-2xl sm:max-h-[92vh] sm:rounded-3xl">
        <div className="flex items-start justify-between gap-3 border-b border-slate-100 px-5 py-4">
          <div>
            <p className="font-heading text-lg font-bold text-navy">{d.title}</p>
            <p className="text-xs text-slate-500">{d.intro}</p>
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
              <div className="hidden gap-2 px-2 text-xs font-semibold text-slate-500 sm:grid sm:grid-cols-[1.4fr_1fr_1fr_2rem]">
                {d.cols.map((c) => (
                  <span key={c}>{c}</span>
                ))}
              </div>
              {rows.map((r, i) => (
                <div key={i} className="grid gap-2 rounded-xl bg-slate-50 p-2 sm:grid-cols-[1.4fr_1fr_1fr_2rem]">
                  <input className={input} aria-label={d.cols[0]} placeholder={d.ph[0]} value={r.a} onChange={(e) => set(i, { a: e.target.value })} data-testid={`decl-a-${i}`} />
                  <input className={input} aria-label={d.cols[1]} placeholder={d.ph[1]} value={r.b} onChange={(e) => set(i, { b: e.target.value })} data-testid={`decl-b-${i}`} />
                  <input className={input} aria-label={d.cols[2]} placeholder={d.ph[2]} value={r.c} onChange={(e) => set(i, { c: e.target.value })} />
                  {rows.length > 1 ? (
                    <button type="button" onClick={() => setRows((x) => x.filter((_, j) => j !== i))} aria-label="Retirer la ligne" className="rounded-lg p-2 text-slate-400 hover:text-rose-600">
                      <Trash2 className="size-4" aria-hidden />
                    </button>
                  ) : (
                    <span />
                  )}
                </div>
              ))}
              <button type="button" onClick={() => setRows((x) => [...x, { a: "", b: "", c: "" }])} className="inline-flex items-center gap-1 font-semibold text-teal-700">
                <Plus className="size-4" aria-hidden /> Ajouter une ligne
              </button>
            </>
          ) : (
            <>
              {missing.length ? (
                <div className="rounded-xl bg-rose-50 p-3 text-rose-900 ring-1 ring-rose-200">
                  <p className="font-semibold">Il manque :</p>
                  <ul className="mt-1 list-disc pl-5">
                    {missing.map((m) => (
                      <li key={m}>{m}</li>
                    ))}
                  </ul>
                </div>
              ) : (
                <p className="flex items-center gap-2 font-semibold text-teal-800">
                  <Check className="size-4" aria-hidden /> Votre déclaration est prête.
                </p>
              )}
              <div>
                <p className="font-semibold text-navy">Votre signature (facultative)</p>
                <SignaturePad value={sig} onChange={setSig} />
              </div>
              <iframe title="Aperçu" srcDoc={doc()} sandbox="" className="h-80 w-full rounded-xl bg-white ring-1 ring-slate-200" />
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
              <button type="button" onClick={next} className="rounded-xl bg-teal-600 px-4 py-2.5 text-sm font-semibold text-white" data-testid="decl-next">
                Voir l&apos;aperçu
              </button>
            ) : (
              <button type="button" disabled={missing.length > 0} onClick={pdf} className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50" data-testid="decl-download">
                <Download className="size-4" aria-hidden /> Télécharger en PDF
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
