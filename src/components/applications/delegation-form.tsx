"use client";

import { useEffect, useState, useTransition } from "react";
import { Check, Download, Loader2, X } from "lucide-react";
import { markDocumentMade } from "@/app/actions/applications";
import { saveLegalRep } from "@/app/actions/dc-info";
import { delegationDocument, delegationMissing, type Delegation } from "@/lib/delegation";
import { SignaturePad } from "@/components/applications/dc-form";

type Loaded = {
  company: { name: string; siret?: string | null; street?: string | null; postal_code: string | null; city: string | null; registry?: string | null; head_office?: string | null; signatory_name?: string | null; signatory_role?: string | null };
  tender: { title: string; buyer: string | null; reference: string | null };
  legal: { name: string | null; role: string | null };
};

const today = () => new Date().toLocaleDateString("fr-FR");

/** Délégation de pouvoir de signature : remplir, deux signatures, aperçu, téléchargement si complet. */
export function DelegationForm({ id, onClose }: { id: string; onClose: () => void }) {
  const [base, setBase] = useState<Loaded | null>(null);
  const [failed, setFailed] = useState(false);
  const [d, setD] = useState<Delegation | null>(null);
  const [step, setStep] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  useEffect(() => {
    fetch(`/api/opportunites/${id}/dc?format=json`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((x: Loaded) => {
        setBase(x);
        const c = x.company;
        setD({
          company: c.name,
          siret: c.siret ?? "",
          address: [c.street, [c.postal_code, c.city].filter(Boolean).join(" ")].filter(Boolean).join(", "),
          registry: c.registry ?? "",
          headOffice: c.head_office ?? "",
          repName: x.legal.name ?? "",
          repRole: x.legal.role ?? "",
          delegateName: c.signatory_name ?? "",
          delegateRole: c.signatory_role ?? "",
          scope: "consultation",
          from: today(),
          until: "",
          place: c.city ?? "",
          date: today(),
          repSignature: null,
          delegateSignature: null,
        });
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

  const set = (p: Partial<Delegation>) => setD((x) => (x ? { ...x, ...p } : x));
  const missing = d ? delegationMissing(d) : [];
  const doc = () => (d && base ? delegationDocument(d, base.tender) : "");
  const input = "mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-teal-600";
  const field = (label: string, k: keyof Delegation, hint?: string) => (
    <label className="block text-xs font-semibold text-slate-600">
      {label}
      <input className={input} value={(d?.[k] as string) ?? ""} onChange={(e) => set({ [k]: e.target.value } as Partial<Delegation>)} data-testid={`deleg-${k}`} />
      {hint && <span className="mt-0.5 block font-normal text-slate-500">{hint}</span>}
    </label>
  );
  const next = () =>
    start(async () => {
      setError(null);
      if (d) await saveLegalRep(d.repName, d.repRole);
      setStep(step + 1);
    });
  const pdf = () => {
    void markDocumentMade(id, "delegation").catch(() => undefined);
    const w = window.open("", "_blank");
    if (!w) return setError("Votre navigateur a bloqué la fenêtre : autorisez les fenêtres pour ce site, puis recommencez.");
    w.document.open();
    w.document.write(doc().replace("</head>", "<style>@page{size:A4;margin:18mm}</style><script>window.onload=function(){setTimeout(function(){window.print()},300)}</script></head>"));
    w.document.close();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-navy/50 sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-label="Délégation de pouvoir" data-testid="delegation-form">
      <div className="flex max-h-[100dvh] w-full max-w-2xl flex-col overflow-hidden bg-white shadow-2xl sm:max-h-[92vh] sm:rounded-3xl">
        <div className="flex items-start justify-between gap-3 border-b border-slate-100 px-5 py-4">
          <div>
            <p className="font-heading text-lg font-bold text-navy">Délégation de pouvoir de signature</p>
            <ol className="mt-1 flex flex-wrap gap-x-3 text-xs font-semibold">
              {["Informations", "Signatures", "Télécharger"].map((s, i) => (
                <li key={s} className={i === step ? "text-teal-700" : "text-slate-400"}>
                  {i < step ? "✓" : `${i + 1}.`} {s}
                </li>
              ))}
            </ol>
          </div>
          <button type="button" onClick={onClose} aria-label="Fermer" className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100">
            <X className="size-5" aria-hidden />
          </button>
        </div>
        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4 text-sm">
          {failed ? (
            <p className="text-rose-700">Impossible de charger vos informations. Rechargez la page et réessayez.</p>
          ) : !d ? (
            <p className="flex items-center gap-2 text-slate-500">
              <Loader2 className="size-4 animate-spin" aria-hidden /> Chargement…
            </p>
          ) : step === 0 ? (
            <>
              <p className="rounded-xl bg-sky px-3 py-2 text-xs text-navy ring-1 ring-slate-200">
                <b>À quoi sert ce document ?</b> Seul le représentant légal (gérant, président) peut engager l&apos;entreprise. Si quelqu&apos;un d&apos;autre signe la candidature, cette délégation prouve à l&apos;acheteur
                qu&apos;il en a le droit. L&apos;acheteur la demande souvent au moment d&apos;attribuer le marché : préparez-la dès maintenant.
              </p>
              <fieldset className="grid gap-3 sm:grid-cols-2">
                <legend className="mb-1 font-semibold text-navy">Le représentant légal, qui donne le pouvoir</legend>
                {field("Prénom et nom", "repName")}
                {field("Fonction", "repRole", "Gérant, Président…")}
              </fieldset>
              <fieldset className="grid gap-3 sm:grid-cols-2">
                <legend className="mb-1 font-semibold text-navy">La personne qui reçoit le pouvoir</legend>
                {field("Prénom et nom", "delegateName")}
                {field("Fonction", "delegateRole", "Responsable commercial, chargé d'affaires…")}
              </fieldset>
              <fieldset className="grid gap-3 sm:grid-cols-2">
                <legend className="mb-1 font-semibold text-navy">L&apos;entreprise</legend>
                {field("SIRET", "siret")}
                {field("Numéro d'immatriculation (RCS)", "registry", "Laissez vide : nous indiquons le SIREN")}
                {field("Siège social", "headOffice", "Laissez vide si c'est l'adresse de l'entreprise")}
              </fieldset>
              <fieldset className="space-y-2">
                <legend className="mb-1 font-semibold text-navy">Pour quoi et jusqu&apos;à quand ?</legend>
                <div className="flex flex-wrap gap-2" role="radiogroup">
                  {(["consultation", "all"] as const).map((v) => (
                    <button key={v} type="button" role="radio" aria-checked={d.scope === v} onClick={() => set({ scope: v })} className={`rounded-xl px-3 py-2 text-sm font-semibold ring-1 ${d.scope === v ? "bg-teal-600 text-white ring-teal-600" : "bg-white text-navy ring-slate-300"}`}>
                      {v === "consultation" ? "Pour cet appel d'offres" : "Pour tous les appels d'offres"}
                    </button>
                  ))}
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  {field("Valable du", "from", "JJ/MM/AAAA")}
                  {field("Au", "until", "JJ/MM/AAAA, par exemple dans un an")}
                </div>
              </fieldset>
            </>
          ) : step === 1 ? (
            <div className="space-y-5">
              <div>
                <p className="font-semibold text-navy">Signature du représentant légal : « Bon pour pouvoir »</p>
                <SignaturePad value={d.repSignature ?? null} onChange={(v) => set({ repSignature: v })} />
              </div>
              <div>
                <p className="font-semibold text-navy">Signature de la personne qui reçoit le pouvoir : « Bon pour acceptation »</p>
                <SignaturePad value={d.delegateSignature ?? null} onChange={(v) => set({ delegateSignature: v })} />
              </div>
              <p className="text-xs text-slate-500">Les signatures restent sur votre appareil. Vous pouvez aussi imprimer le document et le signer à la main, avec le tampon de l&apos;entreprise.</p>
            </div>
          ) : (
            <>
              {missing.length ? (
                <div className="rounded-xl bg-rose-50 p-3 text-rose-900 ring-1 ring-rose-200" data-testid="deleg-missing">
                  <p className="font-semibold">Il manque :</p>
                  <ul className="mt-1 list-disc pl-5">
                    {missing.map((m) => (
                      <li key={m}>{m}</li>
                    ))}
                  </ul>
                </div>
              ) : (
                <p className="flex items-center gap-2 font-semibold text-teal-800">
                  <Check className="size-4" aria-hidden /> Votre délégation est prête.
                </p>
              )}
              <iframe title="Aperçu de la délégation" srcDoc={doc()} sandbox="" className="h-96 w-full rounded-xl bg-white ring-1 ring-slate-200" />
            </>
          )}
          {error && <p className="font-semibold text-rose-700">{error}</p>}
        </div>
        {d && (
          <div className="flex items-center justify-between gap-3 border-t border-slate-100 px-5 py-3">
            {step > 0 ? (
              <button type="button" onClick={() => setStep(step - 1)} className="text-sm font-semibold text-slate-500 hover:text-navy">
                ← Retour
              </button>
            ) : (
              <span />
            )}
            {step < 2 ? (
              <button type="button" disabled={pending} onClick={next} className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-60" data-testid="deleg-next">
                {pending && <Loader2 className="size-4 animate-spin" aria-hidden />} Continuer
              </button>
            ) : (
              <button type="button" disabled={missing.length > 0} onClick={pdf} className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50" data-testid="deleg-download">
                <Download className="size-4" aria-hidden /> Télécharger en PDF
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
