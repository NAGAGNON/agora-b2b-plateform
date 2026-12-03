"use client";

import { markDocumentMade } from "@/app/actions/applications";
import { useEffect, useState } from "react";
import { Check, Download, Loader2, Plus, Trash2, X } from "lucide-react";
import { SignaturePad } from "@/components/applications/dc-form";
import { emptyPrice, engagementDocument, engagementMissing, eur, priceTotals, quoteDocument, quoteMissing, type PriceDoc, type PriceParty } from "@/lib/price-docs";

/**
 * Devis ou acte d'engagement, quand l'acheteur ne fournit pas son modèle : remplir, signer, aperçu, PDF.
 * Les prix restent sur l'appareil (gardés pour cette candidature) : les deux documents partagent les mêmes lignes.
 */
export function PriceForm({ id, kind, onClose }: { id: string; kind: "quote" | "ae"; onClose: () => void }) {
  const key = `lp-price-${id}`;
  const [base, setBase] = useState<PriceParty | null>(null);
  const [failed, setFailed] = useState(false);
  const [d, setD] = useState<PriceDoc | null>(null);
  const [step, setStep] = useState(0);
  const [sig, setSig] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch(`/api/opportunites/${id}/dc?format=json`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((x: PriceParty) => {
        setBase(x);
        let saved: PriceDoc | null = null;
        try {
          saved = JSON.parse(window.localStorage.getItem(key) ?? "null") as PriceDoc | null;
        } catch {}
        setD(saved && Array.isArray(saved.lines) ? { ...emptyPrice(x.company.city), ...saved } : emptyPrice(x.company.city));
      })
      .catch(() => setFailed(true));
  }, [id, key]);
  useEffect(() => {
    if (!d) return;
    try {
      window.localStorage.setItem(key, JSON.stringify(d));
    } catch {}
  }, [d, key]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
    };
  }, [onClose]);

  const ae = kind === "ae";
  const name = ae ? "Acte d'engagement" : "Devis";
  const set = (p: Partial<PriceDoc>) => setD((x) => (x ? { ...x, ...p } : x));
  const line = (i: number, p: Partial<PriceDoc["lines"][number]>) => setD((x) => (x ? { ...x, lines: x.lines.map((l, j) => (j === i ? { ...l, ...p } : l)) } : x));
  const missing = d && base ? (ae ? engagementMissing(d, base) : quoteMissing(d, base)) : [];
  const doc = () => (d && base ? (ae ? engagementDocument(d, base, sig) : quoteDocument(d, base, sig)) : "");
  const input = "w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-teal-600";
  const pdf = () => {
    void markDocumentMade(id, kind).catch(() => undefined);
    const w = window.open("", "_blank");
    if (!w) return setError("Votre navigateur a bloqué la fenêtre : autorisez les fenêtres pour ce site, puis recommencez.");
    w.document.open();
    w.document.write(doc().replace("</head>", "<style>@page{size:A4;margin:14mm}</style><script>window.onload=function(){setTimeout(function(){window.print()},300)}</script></head>"));
    w.document.close();
  };
  const field = (label: string, k: "vat" | "validity" | "delay" | "iban" | "bic" | "place" | "date", hint?: string) => (
    <label className="block text-xs font-semibold text-slate-600">
      {label}
      <input className={input + " mt-1"} value={d?.[k] ?? ""} onChange={(e) => set({ [k]: e.target.value })} data-testid={`price-${k}`} />
      {hint && <span className="mt-0.5 block font-normal text-slate-500">{hint}</span>}
    </label>
  );
  const t = d ? priceTotals(d) : null;

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-navy/50 sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-label={name} data-testid="price-form">
      <div className="flex max-h-[100dvh] w-full max-w-3xl flex-col overflow-hidden bg-white shadow-2xl sm:max-h-[92vh] sm:rounded-3xl">
        <div className="flex items-start justify-between gap-3 border-b border-slate-100 px-5 py-4">
          <div>
            <p className="font-heading text-lg font-bold text-navy">{name}</p>
            <p className="text-xs text-slate-500">
              À utiliser seulement si le dossier de l&apos;acheteur ne contient pas son propre modèle. S&apos;il en fournit un, c&apos;est le sien qu&apos;il faut remplir.
            </p>
          </div>
          <button type="button" onClick={onClose} aria-label="Fermer" className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100">
            <X className="size-5" aria-hidden />
          </button>
        </div>
        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4 text-sm">
          {failed ? (
            <p className="text-rose-700">Impossible de charger vos informations. Rechargez la page et réessayez.</p>
          ) : !d || !base ? (
            <p className="flex items-center gap-2 text-slate-500">
              <Loader2 className="size-4 animate-spin" aria-hidden /> Chargement…
            </p>
          ) : step === 0 ? (
            <>
              <div className="space-y-1.5 rounded-xl bg-white px-3 py-2 text-xs text-slate-700 ring-1 ring-slate-200" data-testid="price-explain">
                <p className="font-semibold text-navy">{ae ? "C'est quoi, un acte d'engagement ?" : "C'est quoi, ce devis ?"}</p>
                <p>
                  {ae
                    ? "C'est le contrat que vous signez avec votre prix : vous vous engagez à réaliser le marché au montant indiqué, et l'acheteur le signe à son tour s'il vous choisit."
                    : "C'est votre prix, détaillé ligne par ligne : ce que vous ferez, en quelle quantité, à quel prix. L'acheteur s'en sert pour comparer les offres."}
                </p>
                <p>
                  <b>Le vrai document est chez l&apos;acheteur.</b> Regardez d&apos;abord dans son dossier sur son site (le lien est sur la fiche de candidature) : s&apos;il fournit {ae ? "son acte d'engagement (« AE » ou formulaire officiel ATTRI1)" : "son tableau de prix (« BPU », « DPGF » ou « DQE »)"}, c&apos;est celui-là qu&apos;il faut remplir et rendre. Ici, nous vous donnons seulement un modèle pour travailler, à utiliser s&apos;il n&apos;y en a pas.
                </p>
                <p>
                  <b>Comment fixer vos prix :</b> partez de ce que demande l&apos;offre (cahier des charges, quantités, délais), de vos compétences et de vos coûts réels (temps passé, salaires, matériel, déplacements, fournitures), puis ajoutez votre marge. N&apos;inventez rien : chaque ligne doit correspondre à une prestation demandée et à un prix que vous êtes prêt à tenir.
                </p>
              </div>
              <p className="rounded-xl bg-sky px-3 py-2 text-xs text-navy ring-1 ring-slate-200">
                Votre entreprise, l&apos;acheteur et l&apos;objet du marché sont déjà repris. Indiquez une ligne par prestation demandée dans le cahier des charges. {ae ? "Le total est reporté dans l'acte d'engagement ; joignez aussi le devis détaillé." : "Les mêmes prix servent à l'acte d'engagement si on vous le demande."}
              </p>
              <div className="space-y-2">
                {d.lines.map((l, i) => (
                  <div key={i} className="grid gap-2 rounded-xl bg-slate-50 p-2 sm:grid-cols-[1.8fr_4.5rem_6rem_7rem_auto]">
                    <input className={input} placeholder="Désignation de la prestation" value={l.label} onChange={(e) => line(i, { label: e.target.value })} data-testid={`price-label-${i}`} />
                    <input className={input} placeholder="Qté" inputMode="decimal" value={l.qty} onChange={(e) => line(i, { qty: e.target.value })} data-testid={`price-qty-${i}`} />
                    <input className={input} placeholder="Unité (m², h, forfait…)" value={l.unit} onChange={(e) => line(i, { unit: e.target.value })} />
                    <input className={input} placeholder="Prix unitaire HT" inputMode="decimal" value={l.price} onChange={(e) => line(i, { price: e.target.value })} data-testid={`price-price-${i}`} />
                    {d.lines.length > 1 && (
                      <button type="button" onClick={() => set({ lines: d.lines.filter((_, j) => j !== i) })} aria-label="Retirer la ligne" className="rounded-lg p-2 text-slate-400 hover:text-rose-600">
                        <Trash2 className="size-4" aria-hidden />
                      </button>
                    )}
                  </div>
                ))}
                <button type="button" onClick={() => set({ lines: [...d.lines, { label: "", qty: "1", unit: "", price: "" }] })} className="inline-flex items-center gap-1 font-semibold text-teal-700">
                  <Plus className="size-4" aria-hidden /> Ajouter une prestation
                </button>
              </div>
              {t && (
                <p className="text-right text-sm text-slate-700">
                  Total HT <b>{eur(t.ht)}</b> · TVA {eur(t.vat)} · <b className="text-navy">TTC {eur(t.ttc)}</b>
                </p>
              )}
              <div className="grid gap-3 sm:grid-cols-2">
                {field("Taux de TVA (%)", "vat", "20 en général ; 10 ou 5,5 pour certains travaux dans les logements")}
                {!ae && field("Validité de l'offre (jours)", "validity", "Voir le règlement de la consultation, souvent 90 à 120 jours")}
                {field("Délai d'exécution proposé (facultatif)", "delay", "Ex. 6 semaines à compter de l'ordre de service")}
                {ae && field("IBAN du compte à créditer", "iban")}
                {ae && field("BIC (facultatif)", "bic")}
                {field("Fait à", "place")}
                {field("Le", "date")}
              </div>
              {!base.company.siret && (
                <p className="text-xs text-rose-700">
                  Votre SIRET manque :{" "}
                  <a href="/dashboard/entreprise#candidatures" className="font-semibold underline">
                    ajoutez-le dans vos informations de candidature
                  </a>
                  .
                </p>
              )}
            </>
          ) : (
            <>
              {missing.length ? (
                <div className="rounded-xl bg-rose-50 p-3 text-rose-900 ring-1 ring-rose-200" data-testid="price-missing">
                  <p className="font-semibold">Il manque :</p>
                  <ul className="mt-1 list-disc pl-5">
                    {missing.map((m) => (
                      <li key={m}>{m}</li>
                    ))}
                  </ul>
                </div>
              ) : (
                <p className="flex items-center gap-2 font-semibold text-teal-800">
                  <Check className="size-4" aria-hidden /> Votre {ae ? "acte d'engagement" : "devis"} est prêt.
                </p>
              )}
              <div>
                <p className="font-semibold text-navy">Votre signature</p>
                <SignaturePad value={sig} onChange={setSig} />
                <p className="mt-1 text-xs text-slate-500">Vous pouvez aussi imprimer le document et le signer à la main, avec le tampon de l&apos;entreprise.</p>
              </div>
              <iframe title={`Aperçu : ${name}`} srcDoc={doc()} sandbox="" className="h-96 w-full rounded-xl bg-white ring-1 ring-slate-200" />
            </>
          )}
          {error && <p className="font-semibold text-rose-700">{error}</p>}
        </div>
        {d && base && (
          <div className="flex items-center justify-between gap-3 border-t border-slate-100 px-5 py-3">
            {step > 0 ? (
              <button type="button" onClick={() => setStep(0)} className="text-sm font-semibold text-slate-500 hover:text-navy">
                ← Modifier
              </button>
            ) : (
              <span />
            )}
            {step === 0 ? (
              <button type="button" onClick={() => setStep(1)} className="rounded-xl bg-teal-600 px-4 py-2.5 text-sm font-semibold text-white" data-testid="price-next">
                Signer et voir l&apos;aperçu
              </button>
            ) : (
              <button type="button" disabled={missing.length > 0} onClick={pdf} className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50" data-testid="price-download">
                <Download className="size-4" aria-hidden /> Télécharger en PDF
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
