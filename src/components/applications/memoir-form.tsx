"use client";

import Link from "next/link";
import { useEffect, useState, useTransition } from "react";
import { Check, Download, Loader2, Plus, Sparkles, Trash2, X } from "lucide-react";
import { suggestMemoirData, writeFullMemoirPart } from "@/app/actions/application-assistant";
import { MEMOIR_PARTS, assembleMemoir } from "@/lib/memoir-full";
import { markDocumentMade, saveMemoirData } from "@/app/actions/applications";
import { memoirDataMissing, memoirText, mergeSuggestion, type MemoirData } from "@/lib/memoir-data";
import { memoirMissing, memoirPdfHtml, type MemoirMeta } from "@/lib/memoir-pdf";

/**
 * Mémoire technique rempli par rubriques, comme les DC1/DC2 : 1) les rubriques (équipe, matériel, méthode,
 * planning, environnement, sécurité), 2) l'aperçu, 3) le téléchargement en PDF quand tout est rempli.
 */
const input = "mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-teal-600";
const need = (empty: boolean) => (empty ? " border-teal-500 bg-teal-50/40 ring-2 ring-teal-100" : "");

/** Choix d'une image : réduite dans le navigateur (300 px de large au plus) avant d'être gardée avec le mémoire. */
function LogoPick({ label, value, onChange, testid }: { label: string; value?: string; onChange: (v: string | undefined) => void; testid: string }) {
  const [err, setErr] = useState<string | null>(null);
  const pick = (file?: File) => {
    setErr(null);
    if (!file) return;
    if (!/^image\/(png|jpeg|webp)$/.test(file.type)) return setErr("Choisissez une image PNG, JPG ou WebP.");
    const url = URL.createObjectURL(file);
    const im = new Image();
    im.onload = () => {
      const k = Math.min(1, 300 / im.width, 160 / im.height);
      const c = document.createElement("canvas");
      c.width = Math.max(1, Math.round(im.width * k));
      c.height = Math.max(1, Math.round(im.height * k));
      c.getContext("2d")?.drawImage(im, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      let out = c.toDataURL("image/webp", 0.85);
      if (!out.startsWith("data:image/webp")) out = c.toDataURL("image/png");
      if (out.length > 110000) return setErr("Image trop lourde : essayez un fichier plus simple.");
      onChange(out);
    };
    im.onerror = () => setErr("Image illisible.");
    im.src = url;
  };
  return (
    <div className="text-xs font-semibold text-slate-600">
      {label}
      <div className="mt-1 flex items-center gap-2">
        {value ? (
          <>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={value} alt="" className="keep-light h-10 max-w-28 rounded bg-white object-contain p-1 ring-1 ring-slate-200" />
            <button type="button" onClick={() => onChange(undefined)} className="font-semibold text-slate-500 hover:text-rose-600">Retirer</button>
          </>
        ) : (
          <label className="cursor-pointer rounded-xl bg-white px-3 py-2 text-sm font-semibold text-teal-700 ring-1 ring-slate-300 hover:ring-teal-600">
            Ajouter une image
            <input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={(e) => pick(e.target.files?.[0])} data-testid={testid} />
          </label>
        )}
      </div>
      {err && <p className="mt-1 font-normal text-rose-700">{err}</p>}
    </div>
  );
}

function Section({ n, title, hint, children }: { n: number; title: string; hint: string; children: React.ReactNode }) {
  return (
    <fieldset className="rounded-2xl p-4 ring-1 ring-slate-200">
      <legend className="px-1 font-semibold text-navy">
        {n}. {title}
      </legend>
      <p className="text-xs text-slate-500">{hint}</p>
      <div className="mt-2 space-y-2">{children}</div>
    </fieldset>
  );
}

export function MemoirForm({ id, meta, initial, fresh, onClose, onSaved, scoring }: { id: string; meta: Omit<MemoirMeta, "date">; initial: MemoirData; fresh?: boolean; onClose: () => void; onSaved: (text: string) => void; scoring?: string | null }) {
  const [d, setD] = useState<MemoirData>(initial);
  const [suggesting, setSuggesting] = useState(false);
  const [suggested, setSuggested] = useState<string | null>(null);
  const propose = () => {
    setSuggesting(true);
    setSuggested(null);
    suggestMemoirData(id)
      .then((r) => {
        if (!r.ok) return setSuggested(r.error);
        setD((x) => mergeSuggestion(x.intro === initial.intro ? { ...x, intro: "" } : x, r.data, r.me));
        setSuggested("ok");
      })
      .catch(() => setSuggested("Les propositions ne sont pas disponibles pour le moment. Vous pouvez remplir vous-même."))
      .finally(() => setSuggesting(false));
  };
  useEffect(() => {
    if (!fresh) return;
    const t = setTimeout(propose, 0);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [step, setStep] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const date = new Date().toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" });
  const full: Omit<MemoirMeta, "date"> = { ...meta, company: { ...meta.company, logo: meta.company.logo || d.myLogo || null }, buyerLogo: d.buyerLogo ?? null };
  const text = d.full?.trim() ? d.full : memoirText(d, meta.title);
  const [writing, setWriting] = useState<number | null>(null);
  const [editFull, setEditFull] = useState(false);
  const writeFull = async () => {
    setError(null);
    const short = memoirText(d, meta.title);
    const parts: string[] = [];
    for (let n = 1; n <= MEMOIR_PARTS.length; n++) {
      setWriting(n);
      const r = await writeFullMemoirPart(id, n, short).catch(() => ({ ok: false as const, error: "La rédaction n'est pas disponible pour le moment. Réessayez." }));
      if (!r.ok) {
        setWriting(null);
        return setError(r.error);
      }
      parts.push(r.text);
    }
    const fullText = assembleMemoir(meta.title, parts);
    const next = { ...d, full: fullText };
    setD(next);
    setWriting(null);
    const s = await saveMemoirData(id, next, fullText);
    if (s.ok) onSaved(fullText);
    else setError(s.error);
  };
  const missing = [...memoirDataMissing(d).map((label) => ({ label, href: undefined as string | undefined })), ...memoirMissing(text, full).filter((x) => x.href)];

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
    };
  }, [onClose]);

  const set = <K extends keyof MemoirData>(k: K, v: MemoirData[K]) => setD((x) => ({ ...x, [k]: v }));
  const row = <K extends "team" | "equipment" | "steps" | "planning">(k: K, i: number, patch: Partial<MemoirData[K][number]>) =>
    setD((x) => ({ ...x, [k]: (x[k] as MemoirData[K][number][]).map((r, j) => (j === i ? { ...r, ...patch } : r)) }));
  const add = <K extends "team" | "equipment" | "steps" | "planning">(k: K, blank: MemoirData[K][number]) => setD((x) => ({ ...x, [k]: [...(x[k] as MemoirData[K][number][]), blank] }));
  const del = <K extends "team" | "equipment" | "steps" | "planning">(k: K, i: number) => setD((x) => ({ ...x, [k]: (x[k] as MemoirData[K][number][]).filter((_, j) => j !== i) }));

  const save = (next: number) =>
    start(async () => {
      setError(null);
      const r = await saveMemoirData(id, d, text);
      if (!r.ok) return setError(r.error);
      onSaved(text);
      setStep(next);
    });
  const download = () => {
    void markDocumentMade(id, "memoir").catch(() => undefined);
    const w = window.open("", "_blank");
    if (!w) return setError("Votre navigateur a bloqué la fenêtre : autorisez les fenêtres pour ce site, puis recommencez.");
    w.document.open();
    w.document.write(memoirPdfHtml(text, { ...full, date }));
    w.document.close();
  };
  const del_ = (onClick: () => void) => (
    <button type="button" onClick={onClick} aria-label="Retirer la ligne" className="self-end rounded-lg p-2 text-slate-400 hover:bg-slate-100 hover:text-rose-600">
      <Trash2 className="size-4" aria-hidden />
    </button>
  );
  const addBtn = (label: string, onClick: () => void) => (
    <button type="button" onClick={onClick} className="inline-flex items-center gap-1 text-sm font-semibold text-teal-700">
      <Plus className="size-4" aria-hidden /> {label}
    </button>
  );

  return (
    <div className="fixed inset-0 z-[80] flex items-end justify-center bg-navy/50 sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-label="Mon mémoire technique" data-testid="memoir-form">
      <div className="flex max-h-[100dvh] w-full max-w-3xl flex-col overflow-hidden bg-white shadow-2xl sm:max-h-[92vh] sm:rounded-3xl">
        <div className="flex items-start justify-between gap-3 border-b border-slate-100 px-5 py-4">
          <div>
            <p className="font-heading text-lg font-bold text-navy">Mon mémoire technique</p>
            <ol className="mt-1 flex flex-wrap gap-x-3 text-xs font-semibold">
              {["Remplir", "Aperçu et téléchargement"].map((s, i) => (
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
          {step === 0 ? (
            <>
              <p className="rounded-xl bg-sky px-3 py-2 text-xs font-semibold text-navy ring-1 ring-slate-200">
                {scoring && <span className="mb-1 block text-teal-800">Comment l&apos;offre sera notée : {scoring}. Soignez surtout ce qui compte le plus.</span>}
                Chaque rubrique est déjà pré-remplie avec un texte de départ : précisez-le avec vos vraies informations et remplacez chaque « [À compléter : …] ». Nous mettons tout en page comme un mémoire professionnel : page de garde, table des matières, tableaux, organigramme et planning.
                <span className="mt-1 block font-normal text-slate-600">
                  Astuce : remplissez une fois vos{" "}
                  <Link href="/dashboard/entreprise#candidatures" className="font-semibold text-teal-700 underline">
                    informations de candidature
                  </Link>{" "}
                  sur votre fiche entreprise : vos prochains documents seront encore plus complets.
                </span>
              </p>
              {suggesting ? (
                <p className="flex items-center gap-2 rounded-xl bg-teal-50 px-3 py-2 text-xs font-semibold text-teal-900 ring-1 ring-teal-200" data-testid="memoir-suggesting">
                  <Loader2 className="size-4 animate-spin" aria-hidden /> Nous préparons des propositions pour chaque rubrique, à partir de votre fiche et de l&apos;annonce (environ 30 secondes)…
                </p>
              ) : suggested === "ok" ? (
                <p className="rounded-xl bg-teal-50 px-3 py-2 text-xs text-teal-900 ring-1 ring-teal-200" data-testid="memoir-suggested">
                  <b>Les rubriques sont pré-remplies avec des propositions.</b> Relisez-les et modifiez librement : c&apos;est votre mémoire. Remplacez chaque « [À compléter : …] » par vos vraies informations (nombre de personnes, matériel, délais).
                </p>
              ) : (
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  {suggested && <span className="text-slate-600">{suggested}</span>}
                  <button type="button" onClick={propose} className="inline-flex items-center gap-1.5 rounded-xl bg-white px-3 py-1.5 font-semibold text-teal-700 ring-1 ring-teal-300 hover:bg-teal-50" data-testid="memoir-propose">
                    <Sparkles className="size-4" aria-hidden /> Proposer un texte pour les rubriques vides
                  </button>
                </div>
              )}
              <div className="rounded-2xl bg-sky p-3 ring-1 ring-slate-200" data-testid="memoir-logos">
                <p className="font-semibold text-navy">Les logos de la page de garde</p>
                <p className="text-xs text-slate-600">Un mémoire avec votre logo et celui de l&apos;acheteur fait tout de suite plus professionnel. Le logo de l&apos;acheteur se trouve souvent sur son site ou en tête de son dossier.</p>
                <div className="mt-2 grid gap-3 sm:grid-cols-2">
                  {!meta.company.logo && <LogoPick label="Votre logo" value={d.myLogo} onChange={(v) => setD((x) => ({ ...x, myLogo: v }))} testid="memoir-my-logo" />}
                  <LogoPick label={`Logo de l'acheteur${meta.buyer ? ` (${meta.buyer})` : ""}, facultatif`} value={d.buyerLogo} onChange={(v) => setD((x) => ({ ...x, buyerLogo: v }))} testid="memoir-buyer-logo" />
                </div>
              </div>
              <Section n={1} title="Compréhension du besoin" hint="Ce que veut l'acheteur, et comment vous y répondez. Nous l'avons pré-rempli avec l'annonce : adaptez-le.">
                <textarea rows={4} className={input + need(d.intro.trim().length < 40)} value={d.intro} onChange={(e) => set("intro", e.target.value)} data-testid="memoir-intro" />
              </Section>
              <Section n={2} title="Moyens humains" hint="Qui travaille sur ce marché : une ligne par personne ou par rôle (la première est le responsable).">
                <label className="block text-xs font-semibold text-slate-600">
                  Effectif dédié au marché
                  <input className={input} placeholder="Ex. : 4 personnes, dont 1 chef d'équipe" value={d.staffTotal} onChange={(e) => set("staffTotal", e.target.value)} />
                </label>
                {d.team.map((t, i) => (
                  <div key={i} className="grid gap-2 sm:grid-cols-[1fr_1.6fr_1fr_auto]">
                    <input className={input + need(!t.role.trim() && i < 2)} placeholder="Rôle (ex. Gérant)" value={t.role} onChange={(e) => row("team", i, { role: e.target.value })} data-testid={`memoir-team-role-${i}`} />
                    <input className={input + need(!t.missions.trim() && i < 2)} placeholder="Missions" value={t.missions} onChange={(e) => row("team", i, { missions: e.target.value })} data-testid={`memoir-team-missions-${i}`} />
                    <input className={input} placeholder="Présence (ex. quotidienne)" value={t.presence} onChange={(e) => row("team", i, { presence: e.target.value })} />
                    {d.team.length > 1 && del_(() => del("team", i))}
                  </div>
                ))}
                {addBtn("Ajouter une personne", () => add("team", { role: "", missions: "", presence: "" }))}
              </Section>
              <Section n={3} title="Moyens matériels" hint="Véhicules, outillage, équipements utilisés pour ce marché.">
                {d.equipment.map((e, i) => (
                  <div key={i} className="grid gap-2 sm:grid-cols-[1.4fr_0.6fr_1.4fr_auto]">
                    <input className={input + need(!e.item.trim() && i === 0)} placeholder="Matériel" value={e.item} onChange={(x) => row("equipment", i, { item: x.target.value })} data-testid={`memoir-eq-${i}`} />
                    <input className={input} placeholder="Quantité" value={e.qty} onChange={(x) => row("equipment", i, { qty: x.target.value })} />
                    <input className={input} placeholder="Utilisation" value={e.use} onChange={(x) => row("equipment", i, { use: x.target.value })} />
                    {d.equipment.length > 1 && del_(() => del("equipment", i))}
                  </div>
                ))}
                {addBtn("Ajouter un matériel", () => add("equipment", { item: "", qty: "", use: "" }))}
              </Section>
              <Section n={4} title="Méthodologie" hint="Comment vous ferez le travail, étape par étape.">
                {d.steps.map((s, i) => (
                  <div key={i} className="space-y-1 rounded-xl bg-slate-50 p-2">
                    <div className="flex gap-2">
                      <input className={input + " font-semibold"} value={s.step} onChange={(e) => row("steps", i, { step: e.target.value })} />
                      {d.steps.length > 1 && del_(() => del("steps", i))}
                    </div>
                    <textarea rows={2} className={input + need(!s.detail.trim() && i < 2)} placeholder="Ce que vous faites à cette étape" value={s.detail} onChange={(e) => row("steps", i, { detail: e.target.value })} data-testid={`memoir-step-${i}`} />
                  </div>
                ))}
                {addBtn("Ajouter une étape", () => add("steps", { step: "", detail: "" }))}
              </Section>
              <Section n={5} title="Planning" hint="Semaine de début et de fin de chaque étape : le diagramme de planning est dessiné automatiquement.">
                {d.planning.map((p, i) => (
                  <div key={i} className="grid grid-cols-[1fr_5rem_5rem_auto] items-end gap-2">
                    <input className={input} value={p.task} onChange={(e) => row("planning", i, { task: e.target.value })} />
                    <input className={input + need(!/^\d+$/.test(p.from.trim()) && i < 2)} inputMode="numeric" placeholder="Sem. début" value={p.from} onChange={(e) => row("planning", i, { from: e.target.value })} data-testid={`memoir-plan-from-${i}`} />
                    <input className={input + need(!/^\d+$/.test(p.to.trim()) && i < 2)} inputMode="numeric" placeholder="Sem. fin" value={p.to} onChange={(e) => row("planning", i, { to: e.target.value })} data-testid={`memoir-plan-to-${i}`} />
                    {d.planning.length > 1 && del_(() => del("planning", i))}
                  </div>
                ))}
                {addBtn("Ajouter une étape", () => add("planning", { task: "", from: "", to: "" }))}
              </Section>
              <Section n={6} title="Mesures environnementales" hint="Tri et évacuation des déchets, produits, déplacements…">
                <textarea rows={3} className={input + need(d.environment.trim().length < 20)} value={d.environment} onChange={(e) => set("environment", e.target.value)} data-testid="memoir-env" />
              </Section>
              <Section n={7} title="Sécurité et prévention" hint="Équipements de protection, balisage, consignes, formation…">
                <textarea rows={3} className={input + need(d.safety.trim().length < 20)} value={d.safety} onChange={(e) => set("safety", e.target.value)} data-testid="memoir-safety" />
              </Section>
              <Section n={8} title="Qualité et suivi (facultatif)" hint="Contrôles, interlocuteur unique, comptes rendus…">
                <textarea rows={3} className={input} value={d.quality} onChange={(e) => set("quality", e.target.value)} />
              </Section>
            </>
          ) : (
            <>
              {missing.length ? (
                <div className="rounded-xl bg-rose-50 p-3 text-rose-900 ring-1 ring-rose-200" data-testid="memoir-missing">
                  <p className="font-semibold">Pour un mémoire complet et professionnel, il manque :</p>
                  <ul className="mt-1 list-disc space-y-1 pl-5">
                    {missing.map((x) => (
                      <li key={x.label}>
                        {x.label}{" "}
                        {x.href ? (
                          <Link href={x.href} className="font-semibold underline">
                            Ajouter
                          </Link>
                        ) : (
                          <button type="button" onClick={() => (d.full && /À compléter/.test(x.label) ? setEditFull(true) : setStep(0))} className="font-semibold underline">
                            Compléter
                          </button>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : (
                <p className="flex items-center gap-2 font-semibold text-teal-800">
                  <Check className="size-4" aria-hidden /> Tout est rempli : votre mémoire est prêt.
                </p>
              )}
              <div className="rounded-2xl bg-sky p-3 ring-1 ring-slate-200" data-testid="memoir-full">
                {writing ? (
                  <p className="flex items-center gap-2 font-semibold text-navy">
                    <Loader2 className="size-4 animate-spin" aria-hidden /> Rédaction de la partie {writing} sur {MEMOIR_PARTS.length} : {MEMOIR_PARTS[writing - 1].title}… (quelques minutes en tout, gardez la page ouverte)
                  </p>
                ) : d.full ? (
                  <>
                    <p className="font-semibold text-navy">Version complète et détaillée</p>
                    <p className="text-xs text-slate-600">Rédigée pour cette offre à partir de vos rubriques. Il reste quelques informations que vous seul connaissez : répondez ci-dessous, nous les plaçons au bon endroit dans le texte.</p>
                    <div className="mt-2 flex flex-wrap gap-3 text-sm font-semibold">
                      <button type="button" onClick={() => setEditFull((x) => !x)} className="text-teal-700 underline">
                        {editFull ? "Fermer le texte" : "Modifier le texte"}
                      </button>
                      <button type="button" onClick={writeFull} className="text-slate-500 underline">
                        Rédiger à nouveau
                      </button>
                      <button type="button" onClick={() => setD((x) => ({ ...x, full: undefined }))} className="text-slate-500 underline">
                        Revenir à la version courte
                      </button>
                    </div>
                    <FillBlanks
                      text={d.full}
                      onApply={(t) => {
                        const next = { ...d, full: t };
                        setD(next);
                        start(async () => {
                          const r = await saveMemoirData(id, next, t);
                          if (r.ok) onSaved(t);
                          else setError(r.error);
                        });
                      }}
                    />
                    {editFull && <textarea rows={18} className="mt-2 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 font-mono text-xs" value={d.full} onChange={(e) => setD((x) => ({ ...x, full: e.target.value }))} data-testid="memoir-full-text" />}
                  </>
                ) : (
                  <>
                    <p className="font-semibold text-navy">Passez à la version complète (20 à 30 pages)</p>
                    <p className="text-xs text-slate-600">Comme un mémoire préparé par un spécialiste : chaque partie est développée pour cette offre (organisation, matériel, méthode étape par étape, contrôles, planning, environnement, sécurité, qualité), avec des tableaux détaillés.</p>
                    <button type="button" onClick={writeFull} className="mt-2 inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-4 py-2 text-sm font-semibold text-white" data-testid="memoir-write-full">
                      <Sparkles className="size-4" aria-hidden /> Rédiger la version complète
                    </button>
                  </>
                )}
              </div>
              <iframe title="Aperçu du mémoire" srcDoc={memoirPdfHtml(text, { ...full, date }).replace(/<script>.*<\/script>/, "")} sandbox="" className="h-[30rem] w-full rounded-xl bg-white ring-1 ring-slate-200" data-testid="memoir-preview" />
            </>
          )}
          {error && <p className="text-sm font-semibold text-rose-700">{error}</p>}
        </div>

        <div className="flex items-center justify-between gap-3 border-t border-slate-100 px-5 py-3">
          {step > 0 ? (
            <button type="button" onClick={() => setStep(0)} className="text-sm font-semibold text-slate-500 hover:text-navy">
              ← Modifier
            </button>
          ) : (
            <span />
          )}
          {step === 0 ? (
            <button type="button" disabled={pending} onClick={() => save(1)} className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-60" data-testid="memoir-next">
              {pending && <Loader2 className="size-4 animate-spin" aria-hidden />} Enregistrer et voir l&apos;aperçu
            </button>
          ) : (
            <button type="button" disabled={missing.length > 0} onClick={download} className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50" data-testid="memoir-download">
              <Download className="size-4" aria-hidden /> Télécharger en PDF
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

/** Les « [À compléter : …] » de la version complète, posés comme de simples questions : la réponse remplace chaque endroit concerné. */
function FillBlanks({ text, onApply }: { text: string; onApply: (t: string) => void }) {
  const holes = Array.from(new Set(Array.from(text.matchAll(/\[À compléter\s*:?\s*([^\]]*)\]/g), (m) => m[0])));
  const [v, setV] = useState<Record<string, string>>({});
  if (!holes.length)
    return <p className="mt-2 text-xs font-semibold text-teal-800">Toutes les informations sont remplies.</p>;
  const label = (h: string) => h.replace(/^\[À compléter\s*:?\s*/, "").replace(/\]$/, "").trim() || "Information à préciser";
  const filled = holes.filter((h) => (v[h] ?? "").trim());
  return (
    <div className="mt-3 rounded-xl bg-white p-3 ring-1 ring-slate-200" data-testid="memoir-blanks">
      <p className="text-sm font-semibold text-navy">
        {holes.length} information{holes.length > 1 ? "s" : ""} à donner
      </p>
      <div className="mt-2 max-h-80 space-y-2 overflow-y-auto pr-1">
        {holes.map((h, i) => (
          <label key={h} className="block text-xs">
            <span className="font-semibold text-slate-700">{label(h)}</span>
            <input
              className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm outline-none focus:border-teal-600"
              value={v[h] ?? ""}
              onChange={(e) => setV((x) => ({ ...x, [h]: e.target.value }))}
              data-testid={`memoir-blank-${i}`}
            />
          </label>
        ))}
      </div>
      <button
        type="button"
        disabled={!filled.length}
        onClick={() => {
          let t = text;
          for (const h of filled) t = t.split(h).join(v[h].trim());
          setV({});
          onApply(t);
        }}
        className="mt-3 rounded-xl bg-teal-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
        data-testid="memoir-blanks-apply"
      >
        Placer mes réponses dans le mémoire
      </button>
    </div>
  );
}
