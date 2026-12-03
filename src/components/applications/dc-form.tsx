"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { Check, Download, Eraser, FileText, Loader2, PenLine, Printer, X } from "lucide-react";
import { dc1Document, dc2Document, dcMissing, type DcCompany, type DcSign, type DcTender } from "@/lib/dc-forms";
import { markDocumentMade } from "@/app/actions/applications";
import { saveDcInfo, type DcInfoInput } from "@/app/actions/dc-info";

/**
 * DC1 / DC2 remplis directement sur le site : 1) les informations (déjà pré-remplies, il ne reste que ce qui manque),
 * 2) la signature (au doigt, à la souris, ou les initiales), 3) le téléchargement (Word ou PDF).
 * Les informations sont enregistrées pour les prochaines candidatures ; la signature reste sur l'appareil.
 */
type Field = { key: keyof DcInfoInput; label: string; hint?: string; long?: boolean; choice?: string[]; dc2?: boolean };
/** Rubriques dans l'ordre des formulaires officiels (DC1 2019, DC2 2023). */
export const FIELDS: { title: string; fields: Field[]; dc2?: boolean }[] = [
  {
    title: "Votre entreprise",
    fields: [
      { key: "street", label: "Numéro et rue" },
      { key: "postal_code", label: "Code postal" },
      { key: "city", label: "Ville" },
      { key: "head_office", label: "Siège social, s'il est à une autre adresse", hint: "Laissez vide si c'est la même adresse" },
      { key: "siret", label: "SIRET (14 chiffres)", hint: "Sur votre Kbis ou sur annuaire-entreprises.data.gouv.fr" },
      { key: "legal_form", label: "Forme juridique", hint: "SARL, SAS, EURL, entreprise individuelle…", dc2: true },
      { key: "is_sme", label: "Votre entreprise est une PME (moins de 250 salariés, chiffre d'affaires de 50 M€ au plus) ?", choice: ["oui", "non"], dc2: true },
      { key: "email", label: "E-mail" },
      { key: "phone", label: "Téléphone" },
    ],
  },
  {
    title: "Votre activité · DC2 rubrique E", dc2: true,
    fields: [
      { key: "registry", label: "Registre professionnel", hint: "Ex. : RCS de Versailles, ou Répertoire des métiers. Laissez vide : nous indiquons le registre avec votre SIRET." },
      { key: "proof_url", label: "Adresse internet de vos justificatifs (facultatif)", hint: "Si vos attestations sont en ligne (ex. coffre-fort numérique)" },
    ],
  },
  {
    title: "Vos chiffres · DC2 rubrique F", dc2: true,
    fields: [
      { key: "last_fiscal_year", label: "Dernier exercice comptable clôturé (année)", hint: "Ex. : 2025" },
      { key: "fiscal_year_end", label: "Date de clôture de l'exercice (JJ/MM)", hint: "Ex. : 31/12" },
      { key: "revenue_1", label: "Chiffre d'affaires HT de ce dernier exercice", hint: "Ex. : 250 000 €" },
      { key: "revenue_2", label: "Chiffre d'affaires HT de l'exercice d'avant", hint: "Laissez vide si l'entreprise n'existait pas" },
      { key: "revenue_3", label: "Chiffre d'affaires HT d'il y a 3 exercices" },
      { key: "insurance", label: "Assurance responsabilité civile professionnelle (assureur, n° de contrat)" },
      { key: "decennale", label: "Pour un marché de travaux : avez-vous une assurance décennale ?", choice: ["oui", "non"] },
    ],
  },
  {
    title: "Vos moyens · DC2 rubrique G", dc2: true,
    fields: [
      { key: "employees", label: "Nombre de salariés" },
      { key: "certifications", label: "Certifications, qualifications", hint: "Séparées par des virgules. Laissez vide si aucune." },
      { key: "references_text", label: "2 ou 3 travaux comparables", hint: "Client, année, montant", long: true },
    ],
  },
  {
    title: "Qui signe ?",
    fields: [
      { key: "signatory_name", label: "Prénom et nom" },
      { key: "signatory_role", label: "Fonction", hint: "Gérant, Président…" },
      { key: "is_legal_rep", label: "Cette personne est-elle le représentant légal de l'entreprise (gérant, président) ?", hint: "Si non, une délégation de pouvoir est ajoutée à vos pièces : elle prouve que cette personne peut signer au nom de l'entreprise.", choice: ["oui", "non"] },
    ],
  },
];
const OPTIONAL = new Set<keyof DcInfoInput>(["certifications", "head_office", "registry", "proof_url", "revenue_2", "revenue_3", "insurance", "decennale", "references_text", "signatory_name", "signatory_role", "is_legal_rep"]);
const SIG_KEY = "lp-signature";

function fromCompany(c: DcCompany): DcInfoInput {
  return {
    street: c.street ?? "", postal_code: c.postal_code ?? "", city: c.city ?? "", siret: c.siret ?? "", legal_form: c.legal_form ?? "",
    email: c.email ?? "", phone: c.phone ?? "", employees: c.employees ?? "",
    revenue_1: c.revenue?.[0] ?? "", revenue_2: c.revenue?.[1] ?? "", revenue_3: c.revenue?.[2] ?? "",
    certifications: c.certifications.join(", "), references_text: c.references ?? "",
    signatory_name: c.signatory_name ?? "", signatory_role: c.signatory_role ?? "",
    head_office: c.head_office ?? "", is_sme: (c.is_sme as "oui" | "non" | null) ?? "", registry: c.registry ?? "", fiscal_year_end: c.fiscal_year_end ?? "",
    last_fiscal_year: c.last_fiscal_year ?? "", insurance: c.insurance ?? "", decennale: (c.decennale as "oui" | "non" | null) ?? "", proof_url: c.proof_url ?? "",
    is_legal_rep: (c.is_legal_rep as "oui" | "non" | null) ?? "",
  };
}
function toCompany(base: DcCompany, f: DcInfoInput): DcCompany {
  const s = (k: keyof DcInfoInput) => (f[k]?.trim() ? f[k]!.trim() : null);
  return {
    ...base,
    street: s("street"), postal_code: s("postal_code"), city: s("city"), siret: s("siret")?.replace(/\s+/g, "") ?? null, legal_form: s("legal_form"),
    email: s("email"), phone: s("phone"), employees: s("employees"), revenue: [s("revenue_1"), s("revenue_2"), s("revenue_3")],
    certifications: (f.certifications ?? "").split(/\s*[,;]\s*/).filter(Boolean), references: s("references_text"),
    signatory_name: s("signatory_name"), signatory_role: s("signatory_role"),
    head_office: s("head_office"), is_sme: s("is_sme"), registry: s("registry"), fiscal_year_end: s("fiscal_year_end"),
    last_fiscal_year: s("last_fiscal_year"), insurance: s("insurance"), decennale: s("decennale"), proof_url: s("proof_url"),
  };
}

/** Document Word (MHTML) : la signature dessinée est jointe comme vraie image, lisible par Word. */
function wordFile(html: string): Blob {
  const m = html.match(/src="data:image\/png;base64,([A-Za-z0-9+/=]+)"/);
  if (!m) return new Blob(["\ufeff", html], { type: "application/msword" });
  const b = "----=_LinkProB2B_DC";
  const body = html.replace(m[0], 'src="signature.png"');
  const img = m[1].replace(/.{76}/g, "$&\r\n");
  const mht = [
    "MIME-Version: 1.0",
    `Content-Type: multipart/related; boundary="${b}"; type="text/html"`,
    "",
    `--${b}`,
    'Content-Type: text/html; charset="utf-8"',
    "Content-Transfer-Encoding: 8bit",
    "Content-Location: file:///C:/document.htm",
    "",
    body,
    "",
    `--${b}`,
    "Content-Type: image/png",
    "Content-Transfer-Encoding: base64",
    "Content-Location: file:///C:/signature.png",
    "",
    img,
    "",
    `--${b}--`,
  ].join("\r\n");
  return new Blob([mht], { type: "application/msword" });
}

export function SignaturePad({ value, onChange }: { value: string | null; onChange: (png: string | null) => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const dirty = useRef(false);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const r = c.getBoundingClientRect();
    const k = window.devicePixelRatio || 1;
    c.width = Math.round(r.width * k);
    c.height = Math.round(r.height * k);
    const ctx = c.getContext("2d")!;
    ctx.scale(k, k);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.lineWidth = 2.6;
    ctx.strokeStyle = "#0F2D4A";
    if (value) {
      const img = new Image();
      img.onload = () => ctx.drawImage(img, 0, 0, r.width, r.height);
      img.src = value;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const pos = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top] as const;
  };
  const end = () => {
    if (!drawing.current) return;
    drawing.current = false;
    const c = ref.current;
    if (!c || !dirty.current) return;
    // Image réduite (taille du document) pour un fichier léger.
    const out = document.createElement("canvas");
    out.width = 440;
    out.height = 160;
    out.getContext("2d")!.drawImage(c, 0, 0, 440, 160);
    onChange(out.toDataURL("image/png"));
  };
  return (
    <div>
      <canvas
        ref={ref}
        aria-label="Zone de signature : signez avec la souris ou le doigt"
        className="h-40 w-full touch-none rounded-xl border-2 border-dashed border-slate-300 bg-white"
        data-testid="dc-signature-pad"
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          drawing.current = true;
          dirty.current = true;
          const ctx = e.currentTarget.getContext("2d")!;
          const [x, y] = pos(e);
          ctx.beginPath();
          ctx.moveTo(x, y);
          ctx.lineTo(x + 0.1, y + 0.1);
          ctx.stroke();
        }}
        onPointerMove={(e) => {
          if (!drawing.current) return;
          const ctx = e.currentTarget.getContext("2d")!;
          const [x, y] = pos(e);
          ctx.lineTo(x, y);
          ctx.stroke();
        }}
        onPointerUp={end}
        onPointerLeave={end}
      />
      <button
        type="button"
        onClick={() => {
          const c = ref.current;
          if (c) c.getContext("2d")!.clearRect(0, 0, c.width, c.height);
          dirty.current = false;
          onChange(null);
        }}
        className="mt-2 inline-flex items-center gap-1.5 text-sm font-semibold text-slate-600 hover:text-navy"
      >
        <Eraser className="size-4" aria-hidden /> Effacer
      </button>
    </div>
  );
}

export function DcForm({ id, onClose, form: startForm = "dc1" }: { id: string; onClose: () => void; form?: "dc1" | "dc2" }) {
  const [step, setStep] = useState(0);
  // DC1 puis DC2 : un formulaire à la fois, chacun pré-rempli avec ce que nous savons déjà
  const [form, setForm] = useState<"dc1" | "dc2">(startForm);
  const groups = FIELDS.filter((g) => form === "dc2" || !g.dc2).map((g) => ({ ...g, fields: g.fields.filter((x) => form === "dc2" || !x.dc2) }));
  const label = form === "dc1" ? "Lettre de candidature (DC1)" : "Présentation de votre entreprise (DC2)";
  const [base, setBase] = useState<{ company: DcCompany; tender: DcTender } | null>(null);
  const [failed, setFailed] = useState(false);
  const [f, setF] = useState<DcInfoInput>({});
  const [lots, setLots] = useState<string[]>([]);
  const [savedSig] = useState<{ png?: string; initials?: string }>(() => {
    try {
      return JSON.parse(localStorage.getItem(SIG_KEY) ?? "{}") as { png?: string; initials?: string };
    } catch {
      return {};
    }
  });
  const [mode, setMode] = useState<"draw" | "initials">(savedSig.initials && !savedSig.png ? "initials" : "draw");
  const [sig, setSig] = useState<string | null>(savedSig.png ?? null);
  const [initials, setInitials] = useState(savedSig.initials ?? "");
  const [remember, setRemember] = useState(true);
  const [place, setPlace] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const today = new Date().toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" });

  useEffect(() => {
    fetch(`/api/opportunites/${id}/dc?format=json`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((d: { company: DcCompany; tender: DcTender }) => {
        setBase(d);
        setF(fromCompany(d.company));
        setPlace(d.company.city ?? "");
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

  const all = groups.flatMap((g) => g.fields);
  // Entrée : passe à la case suivante (de préférence la prochaine encore vide)
  const nextOnEnter = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    const inputs = Array.from(document.querySelectorAll<HTMLInputElement>("[data-dc-input]"));
    const i = inputs.indexOf(e.currentTarget);
    const next = inputs.slice(i + 1).find((x) => !x.value.trim()) ?? inputs[i + 1];
    next?.focus();
  };
  const missing = all.filter((x) => !OPTIONAL.has(x.key) && !f[x.key]?.trim());
  const sign: DcSign = {
    lots,
    place,
    date: today,
    signature: mode === "draw" ? sig : null,
    initials: mode === "initials" ? initials : null,
  };
  const signed = mode === "draw" ? Boolean(sig) : Boolean(initials.trim());

  const saveInfo = () =>
    start(async () => {
      setError(null);
      const r = await saveDcInfo(f);
      if (!r.ok) return setError(r.error);
      setStep(1);
    });

  const goDownload = () => {
    try {
      if (remember) localStorage.setItem(SIG_KEY, JSON.stringify(mode === "draw" ? { png: sig } : { initials }));
      else localStorage.removeItem(SIG_KEY);
    } catch {
      // stockage indisponible
    }
    setStep(2);
  };

  const build = (form: "dc1" | "dc2") => {
    if (!base) return "";
    const c = toCompany(base.company, f);
    return form === "dc1" ? dc1Document(c, base.tender, sign) : dc2Document(c, base.tender, sign);
  };
  const fileName = (form: string, ext: string) => `${form.toUpperCase()}-${(base?.company.name ?? "entreprise").replace(/[^\w-]+/g, "-").slice(0, 40)}.${ext}`;
  const word = (form: "dc1" | "dc2") => {
    void markDocumentMade(id, form).catch(() => undefined);
    const url = URL.createObjectURL(wordFile(build(form)));
    const a = document.createElement("a");
    a.href = url;
    a.download = fileName(form, "doc");
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  };
  const pdf = (form: "dc1" | "dc2") => {
    void markDocumentMade(id, form).catch(() => undefined);
    const w = window.open("", "_blank");
    if (!w) return setError("Votre navigateur a bloqué la fenêtre : autorisez les fenêtres pour ce site, puis recommencez.");
    const html = build(form).replace(
      "</head>",
      `<style>@page{margin:16mm}body{margin:0}</style><script>window.onload=function(){setTimeout(function(){window.print()},300)}</script></head>`,
    );
    w.document.open();
    w.document.write(html);
    w.document.close();
    w.document.title = fileName(form, "pdf");
  };

  const steps = ["Vos informations", "Signature", "Télécharger"];
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-navy/50 sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-label={`Remplir ma ${label}`} data-testid="dc-form">
      <div className="flex max-h-[100dvh] w-full max-w-2xl flex-col overflow-hidden bg-white shadow-2xl sm:max-h-[92vh] sm:rounded-3xl">
        <div className="flex items-start justify-between gap-3 border-b border-slate-100 px-5 py-4">
          <div>
            <p className="font-heading text-lg font-bold text-navy">
              {form === "dc1" ? "1/2 · " : "2/2 · "}
              {label}
            </p>
            <ol className="mt-1 flex flex-wrap gap-x-3 text-xs font-semibold">
              {steps.map((s, i) => (
                <li key={s} className={i === step ? "text-teal-700" : i < step ? "text-slate-500" : "text-slate-400"}>
                  {i < step ? "✓" : `${i + 1}.`} {s}
                </li>
              ))}
            </ol>
          </div>
          <button type="button" onClick={onClose} aria-label="Fermer" className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100">
            <X className="size-5" aria-hidden />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4 text-sm">
          {failed ? (
            <p className="text-rose-700">Impossible de charger vos informations. Rechargez la page et réessayez.</p>
          ) : !base ? (
            <p className="flex items-center gap-2 text-slate-500">
              <Loader2 className="size-4 animate-spin" aria-hidden /> Chargement de vos informations…
            </p>
          ) : step === 0 ? (
            <div className="space-y-5">
              <p className="rounded-xl bg-sky px-3 py-2 text-xs font-semibold text-navy ring-1 ring-slate-200" data-testid="dc-official">
                {form === "dc1"
                  ? "Formulaire officiel du ministère de l'Économie : DC1, lettre de candidature (version du 01/04/2019). Il dit qui vous êtes et à quoi vous répondez. Ensuite, nous passerons au DC2."
                  : "Formulaire officiel du ministère de l'Économie : DC2, déclaration du candidat (version du 21/11/2023). Il présente vos chiffres, vos moyens et vos références. Ce que vous avez saisi pour le DC1 est déjà repris."}
              </p>
              <p className="text-slate-600">
                {missing.length
                  ? `Nous avons déjà rempli ce que nous savions. Il manque ${missing.length} information${missing.length > 1 ? "s" : ""} : complétez les cases entourées. Vous ne les saisirez qu'une fois.`
                  : "Tout est rempli. Vérifiez, puis passez à la signature."}
              </p>
              <p className="text-xs text-slate-500">
                Ce que vous saisissez ici est gardé pour vos prochaines candidatures. Vous pouvez aussi tout remplir à l&apos;avance dans{" "}
                <a href="/dashboard/entreprise#candidatures" className="font-semibold text-teal-700 underline">
                  votre fiche entreprise, rubrique « Informations pour vos candidatures »
                </a>
                .
              </p>
              {form === "dc1" && base.tender.lots.length > 0 && (
                <fieldset>
                  <legend className="font-semibold text-navy">Pour quel(s) lot(s) candidatez-vous ?</legend>
                  <div className="mt-2 space-y-1.5">
                    {base.tender.lots.map((l) => (
                      <label key={l} className="flex items-start gap-2">
                        <input type="checkbox" className="mt-0.5 size-4 accent-teal-600" checked={lots.includes(l)} onChange={(e) => setLots(e.target.checked ? [...lots, l] : lots.filter((x) => x !== l))} />
                        <span>{l}</span>
                      </label>
                    ))}
                  </div>
                </fieldset>
              )}
              {groups.map((g) => (
                <fieldset key={g.title}>
                  <legend className="font-semibold text-navy">{g.title}</legend>
                  <div className="mt-2 grid gap-3 sm:grid-cols-2">
                    {g.fields.map((x) => {
                      const empty = !OPTIONAL.has(x.key) && !f[x.key]?.trim();
                      const cls = `mt-1 w-full rounded-xl border px-3 py-2 text-sm outline-none focus:border-teal-600 ${empty ? "border-teal-500 bg-teal-50/40 ring-2 ring-teal-100" : "border-slate-300 bg-white"}`;
                      return (
                        <label key={x.key} className={x.long || x.choice ? "sm:col-span-2" : ""}>
                          <span className="text-xs font-semibold text-slate-600">{x.label}</span>
                          {x.choice ? (
                            <span className="mt-1 flex gap-2" role="radiogroup">
                              {x.choice.map((o) => (
                                <button key={o} type="button" role="radio" aria-checked={f[x.key] === o} onClick={() => setF({ ...f, [x.key]: o })} className={`rounded-xl px-4 py-2 text-sm font-semibold ring-1 ${f[x.key] === o ? "bg-teal-600 text-white ring-teal-600" : empty ? "bg-teal-50/40 text-navy ring-2 ring-teal-300" : "bg-white text-navy ring-slate-300"}`} data-testid={`dc-field-${x.key}-${o}`}>
                                  {o === "oui" ? "Oui" : "Non"}
                                </button>
                              ))}
                            </span>
                          ) : x.long ? (
                            <textarea rows={3} className={cls} value={f[x.key] ?? ""} onChange={(e) => setF({ ...f, [x.key]: e.target.value })} data-testid={`dc-field-${x.key}`} />
                          ) : (
                            <input className={cls} value={f[x.key] ?? ""} onChange={(e) => setF({ ...f, [x.key]: e.target.value })} onKeyDown={nextOnEnter} data-dc-input data-testid={`dc-field-${x.key}`} inputMode={x.key === "siret" || x.key === "postal_code" ? "numeric" : undefined} />
                          )}
                          {x.hint && <span className="mt-0.5 block text-xs text-slate-500">{x.hint}</span>}
                        </label>
                      );
                    })}
                  </div>
                </fieldset>
              ))}
            </div>
          ) : step === 1 ? (
            <div className="space-y-4">
              <div className="inline-flex rounded-xl bg-slate-100 p-1 text-sm font-semibold">
                <button type="button" onClick={() => setMode("draw")} className={`rounded-lg px-3 py-1.5 ${mode === "draw" ? "bg-white text-navy shadow" : "text-slate-500"}`}>
                  Signer avec le doigt ou la souris
                </button>
                <button type="button" onClick={() => setMode("initials")} className={`rounded-lg px-3 py-1.5 ${mode === "initials" ? "bg-white text-navy shadow" : "text-slate-500"}`} data-testid="dc-mode-initials">
                  Mettre mes initiales
                </button>
              </div>
              {mode === "draw" ? (
                <SignaturePad value={sig} onChange={setSig} />
              ) : (
                <label className="block">
                  <span className="text-xs font-semibold text-slate-600">Vos initiales (ou prénom et nom)</span>
                  <input className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2" value={initials} onChange={(e) => setInitials(e.target.value.slice(0, 60))} data-testid="dc-initials" />
                  {initials.trim() && <span className="mt-2 block text-3xl text-navy" style={{ fontFamily: "'Brush Script MT','Segoe Script',cursive" }}>{initials}</span>}
                </label>
              )}
              <div className="grid gap-3 sm:grid-cols-2">
                <label>
                  <span className="text-xs font-semibold text-slate-600">Fait à</span>
                  <input className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2" value={place} onChange={(e) => setPlace(e.target.value)} />
                </label>
                <div>
                  <span className="text-xs font-semibold text-slate-600">Le</span>
                  <p className="mt-1 rounded-xl bg-slate-50 px-3 py-2">{today}</p>
                </div>
              </div>
              <label className="flex items-center gap-2 text-slate-600">
                <input type="checkbox" className="size-4 accent-teal-600" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
                Garder ma signature sur cet appareil (elle n&apos;est pas envoyée sur nos serveurs)
              </label>
              <details className="text-slate-600">
                <summary className="cursor-pointer text-xs font-semibold text-teal-700">En savoir plus</summary>
                <p className="mt-1">
                  Pour déposer une candidature, la signature n&apos;est en général pas obligatoire : c&apos;est l&apos;entreprise retenue qui signe ensuite. Si l&apos;acheteur exige
                  une signature électronique avec certificat, une signature dessinée ne suffit pas : son règlement le précise.
                </p>
              </details>
            </div>
          ) : (
            <div className="space-y-3" data-testid="dc-downloads">
              <p className="flex items-center gap-2 font-semibold text-teal-800">
                <Check className="size-4" aria-hidden /> Votre {form.toUpperCase()} est prêt.
              </p>
              {[form].map((form) => (
                <div key={form} className="rounded-2xl p-4 ring-1 ring-slate-200">
                  <p className="flex items-center gap-2 font-semibold text-navy">
                    <FileText className="size-4" aria-hidden /> {form === "dc1" ? "Lettre de candidature (DC1)" : "Présentation de votre entreprise (DC2)"}
                  </p>
                  <details className="mt-2" data-testid={`dc-preview-${form}`}>
                    <summary className="cursor-pointer text-xs font-semibold text-teal-700">Voir le document rempli</summary>
                    <iframe title={`Aperçu ${form.toUpperCase()}`} srcDoc={build(form)} sandbox="" className="mt-2 h-96 w-full rounded-xl bg-white ring-1 ring-slate-200" />
                  </details>
                  {(() => {
                    const miss = base ? dcMissing(toCompany(base.company, f), base.tender, sign, form) : [];
                    return miss.length ? (
                      <div className="mt-3 rounded-xl bg-rose-50 p-3 text-sm text-rose-900 ring-1 ring-rose-200" data-testid={`dc-missing-${form}`}>
                        <p className="font-semibold">Pour un document complet, il manque :</p>
                        <ul className="mt-1 list-disc pl-5">
                          {miss.map((m) => (
                            <li key={m}>{m}</li>
                          ))}
                        </ul>
                        <button type="button" onClick={() => setStep(0)} className="mt-2 font-semibold text-rose-800 underline">
                          Compléter maintenant
                        </button>
                      </div>
                    ) : null;
                  })() ?? (
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button type="button" onClick={() => pdf(form)} className="inline-flex items-center gap-1.5 rounded-xl bg-navy px-3 py-2 text-sm font-semibold text-white" data-testid={`dc-pdf-${form}`}>
                      <Printer className="size-4" aria-hidden /> En PDF
                    </button>
                    <button type="button" onClick={() => word(form)} className="inline-flex items-center gap-1.5 rounded-xl bg-white px-3 py-2 text-sm font-semibold text-navy ring-1 ring-slate-300" data-testid={`dc-word-${form}`}>
                      <Download className="size-4" aria-hidden /> En Word
                    </button>
                  </div>
                  )}
                </div>
              ))}
              <p className="text-xs text-slate-500">« En PDF » ouvre le document : choisissez « Enregistrer au format PDF ». Ajoutez ensuite ces fichiers sur le site de dépôt.</p>
            </div>
          )}
          {error && <p className="mt-3 text-sm font-semibold text-rose-700">{error}</p>}
        </div>

        {base && (
          <div className="flex items-center justify-between gap-3 border-t border-slate-100 px-5 py-3">
            {step > 0 ? (
              <button type="button" onClick={() => setStep(step - 1)} className="text-sm font-semibold text-slate-500 hover:text-navy">
                ← Retour
              </button>
            ) : (
              <span />
            )}
            {step === 0 ? (
              <button type="button" disabled={pending} onClick={saveInfo} className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-60" data-testid="dc-next-info">
                {pending ? <Loader2 className="size-4 animate-spin" aria-hidden /> : null} Enregistrer et signer
              </button>
            ) : step === 1 ? (
              <button type="button" onClick={goDownload} className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2.5 text-sm font-semibold ${signed ? "bg-teal-600 text-white" : "bg-white text-navy ring-1 ring-slate-300"}`} data-testid="dc-next-sign">
                <PenLine className="size-4" aria-hidden /> {signed ? "Valider ma signature" : "Continuer sans signer"}
              </button>
            ) : form === "dc1" ? (
              <button
                type="button"
                onClick={() => {
                  setForm("dc2");
                  setStep(0);
                }}
                className="rounded-xl bg-teal-600 px-4 py-2.5 text-sm font-semibold text-white"
                data-testid="dc-go-dc2"
              >
                Passer au DC2 →
              </button>
            ) : (
              <button type="button" onClick={onClose} className="rounded-xl bg-teal-600 px-4 py-2.5 text-sm font-semibold text-white">
                Terminé
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
