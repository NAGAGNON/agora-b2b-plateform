"use client";

import { docKind, docRequirement, type Reused } from "@/lib/doc-reuse";
import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  CalendarClock,
  Check,
  ExternalLink,
  FolderOpen,
  Lightbulb,
  PenLine,
  Search,
  X,
  XCircle,
} from "lucide-react";
import { trackCta } from "@/app/actions/cta";
import { logGuidedStep } from "@/app/actions/applications";
import { goBackToSearch } from "@/components/applications/return-point";
import { cn } from "@/lib/cn";
import { FORM_GUIDE, type DepositDoc, type DepositPlatform } from "@/lib/deposit-platforms";

/** Une question du parcours guidé : une pièce à fournir, le compte chez l'acheteur, puis le dépôt. */
export type GuidedQuestion =
  | { kind: "doc"; index: number; doc: DepositDoc }
  | { kind: "account" }
  | { kind: "deposit" };

type Form =
  | "dc1"
  | "dc2"
  | "refs"
  | "delegation"
  | "staff"
  | "equipment"
  | "turnover"
  | "ae"
  | "quote";

/** Position mémorisée sur cet appareil (les pièces cochées, elles, sont enregistrées sur le compte). */
export const guidedKey = (id: string) => `lp-guided-${id}`;
export function readGuidedPos(id: string): number | null {
  try {
    const v = window.localStorage.getItem(guidedKey(id));
    return v === null ? null : Number(v);
  } catch {
    return null;
  }
}

/**
 * Parcours guidé « une question à la fois » : tout le reste de la page est flouté, une seule question au centre,
 * une bulle qui explique à quoi sert la pièce et pourquoi l'acheteur la demande. « Non » propose aussitôt une
 * solution (formulaire pré-rempli, mémoire rédigé ensemble, dossier de l'acheteur). Tout est enregistré.
 */
export function GuidedFlow({
  id,
  title,
  days,
  documents,
  done,
  accountDone,
  site,
  depositHref,
  onDone,
  onAccountDone,
  onAccountLeave,
  onDeposit,
  onDeposited,
  onMemoir,
  onForm,
  onWithdraw,
  onClose,
  notes,
  findInfo,
  reused,
  checks = [],
  subcontractHref,
}: {
  /** Sous-traitance filtrée sur le métier et le département de l'offre */
  subcontractHref?: string;
  id: string;
  title: string;
  days: number | null;
  documents: DepositDoc[];
  done: number[];
  accountDone: boolean;
  site: DepositPlatform;
  depositHref: string;
  onDone: (i: number, v: boolean) => void;
  onAccountDone: () => void;
  onAccountLeave: () => void;
  onDeposit: () => void;
  onDeposited: () => void;
  onMemoir: () => void;
  onForm: (f: Form) => void;
  onWithdraw: () => void;
  onClose: () => void;
  /** « + Note » sous chaque question : les mêmes notes que sur la page complète. */
  notes?: (q: GuidedQuestion) => ReactNode;
  /** Numéro de l'annonce et contact de l'acheteur, pour la retrouver sur son site. */
  findInfo?: ReactNode;
  /** Pièces déjà fournies pour une autre candidature (Kbis, attestations…), encore valables. */
  reused?: Reused;
  /** Points à vérifier avant le dépôt, tirés de l'annonce (certifications, visite…) : ok = déjà en règle. */
  checks?: { ok: boolean; label: string }[];
}) {
  const questions: GuidedQuestion[] = [
    // L'acte d'engagement se remplit en dernier, une fois le prix fixé : il passe après les autres pièces.
    ...documents
      .map((doc, index) => ({ kind: "doc" as const, index, doc }))
      .sort((x, y) => Number(x.doc.action === "ae") - Number(y.doc.action === "ae")),
    { kind: "account" },
    { kind: "deposit" },
  ];
  const isDone = (q: GuidedQuestion) =>
    q.kind === "doc"
      ? done.includes(20 + q.index)
      : q.kind === "account"
        ? accountDone
        : false;
  const firstOpen = Math.max(
    0,
    questions.findIndex((q) => !isDone(q)),
  );
  const [pos, setPos] = useState(() => {
    const saved = typeof window === "undefined" ? null : readGuidedPos(id);
    return saved !== null && saved >= 0 && saved < questions.length
      ? saved
      : firstOpen;
  });
  const [welcome, setWelcome] = useState(() =>
    typeof window === "undefined"
      ? false
      : readGuidedPos(id) !== null && pos > 0,
  );
  const [no, setNo] = useState(false);
  const [tipHidden, setTipHidden] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [accountLeft, setAccountLeft] = useState(false);
  // Parti sur un autre site (inscription, dépôt, document) : à son retour, on lui demande où il en est
  const [away, setAway] = useState<null | "doc" | "account" | "deposit">(null);
  const [back, setBack] = useState(false);
  // Fond flouté pendant le questionnaire (retiré à la fermeture)
  useEffect(() => {
    document.body.classList.add("guided-open");
    return () => document.body.classList.remove("guided-open");
  }, []);
  const leave = (kind: "doc" | "account" | "deposit") => {
    setAway(kind);
    setBack(false);
    logGuidedStep(id, "away", pos, questions.length, kind).catch(() => null);
    trackCta(`guided_away_${kind}`, path).catch(() => null);
  };
  const q = questions[Math.min(pos, questions.length - 1)];
  const path = `/dashboard/candidatures/${id}`;
  const label = q.kind === "doc" ? q.doc.name : q.kind === "account" ? "Compte sur la plateforme de l'acheteur" : "Dépôt du dossier";
  // Suivi pour l'équipe : étape vue et réponses (aucun texte saisi)
  const log = (action: Parameters<typeof logGuidedStep>[1]) => {
    logGuidedStep(id, action, pos, questions.length, label).catch(() => null);
  };
  const quit = () => {
    log("later");
    setLeaving(true);
  };
  useEffect(() => {
    logGuidedStep(id, "view", pos, questions.length, label).catch(() => null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, pos]);

  useEffect(() => {
    try {
      window.localStorage.setItem(guidedKey(id), String(pos));
    } catch {
      // stockage indisponible : on repartira de la première question non faite
    }
  }, [id, pos]);
  // Fenêtre au premier plan : la page derrière ne défile plus ; Échap = « je continue plus tard »
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setLeaving(true);
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
    };
  }, []);

  useEffect(() => {
    if (!away) return;
    const onBack = () => {
      if (document.visibilityState === "visible") setBack(true);
    };
    window.addEventListener("focus", onBack);
    document.addEventListener("visibilitychange", onBack);
    return () => {
      window.removeEventListener("focus", onBack);
      document.removeEventListener("visibilitychange", onBack);
    };
  }, [away]);

  const go = (next: number) => {
    setWelcome(false);
    setAway(null);
    setBack(false);
    setNo(false);
    setTipHidden(false);
    setAccountLeft(false);
    setPos(Math.max(0, Math.min(questions.length - 1, next)));
  };
  const yes = () => {
    if (q.kind === "doc") onDone(20 + q.index, true);
    if (q.kind === "account") onAccountDone();
    trackCta(`guided_yes_${q.kind}`, path).catch(() => null);
    log("yes");
    go(pos + 1);
  };
  const answerNo = () => {
    setNo(true);
    trackCta(`guided_no_${q.kind}`, path).catch(() => null);
    log("no");
  };

  const step = q.kind === "doc" ? 1 : q.kind === "account" ? 2 : 3;
  const stepLabel = [
    "Vos documents",
    "Votre compte chez l'acheteur",
    "Le dépôt",
  ][step - 1];
  const percent = Math.round(
    (questions.filter(isDone).length / questions.length) * 100,
  );

  const tip =
    q.kind === "doc"
      ? { title: "À quoi ça sert", text: q.doc.what }
      : q.kind === "account"
        ? {
            title: "Pourquoi un compte ?",
            text: `L'acheteur ne reçoit les dossiers que sur ${site.name}. Le compte est gratuit. Créez-le dès maintenant : sa validation peut prendre un peu de temps.`,
          }
        : {
            title: "Pourquoi déposer la veille ?",
            text: "Une offre arrivée une minute après l'heure limite est refusée, sans exception, et les sites saturent souvent le dernier jour. Gardez l'accusé de dépôt : c'est votre preuve.",
          };

  return (
    <div
      className="fixed inset-0 z-[60] flex flex-col bg-navy/60 backdrop-blur-xl"
      role="dialog"
      aria-modal="true"
      aria-label="Ma candidature, question par question"
      data-testid="guided-flow"
    >
      <header className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 bg-white px-4 py-3 shadow-sm sm:px-8">
        <p className="min-w-0 truncate text-sm text-slate-600">
          <b className="text-navy">Ma candidature</b> · {title}
        </p>
        <div className="flex min-w-[220px] flex-1 items-center gap-3 sm:max-w-md">
          <span
            className="shrink-0 text-sm font-bold text-navy"
            data-testid="guided-count"
          >
            Question {pos + 1} sur {questions.length}
          </span>
          <span className="h-3 flex-1 rounded-full bg-slate-200">
            <span
              className="block h-3 rounded-full bg-gradient-to-r from-teal to-electric transition-all"
              style={{ width: `${Math.max(4, percent)}%` }}
            />
          </span>
        </div>
        <div className="flex items-center gap-3">
          {days !== null && (
            <span
              className={cn(
                "inline-flex items-center gap-1 text-sm font-semibold",
                days <= 7 ? "text-rose-700" : "text-navy",
              )}
            >
              <CalendarClock className="size-4" aria-hidden />{" "}
              {days <= 0 ? "Dernier jour" : `J-${days}`}
            </span>
          )}
          <button
            type="button"
            onClick={quit}
            aria-label="Fermer"
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
          >
            <X className="size-5" aria-hidden />
          </button>
        </div>
      </header>

      <div className="flex flex-1 items-start justify-center overflow-y-auto px-4 py-6 sm:items-center sm:py-10">
        {leaving ? (
          <div
            className="animate-rise w-full max-w-2xl rounded-3xl bg-white p-6 shadow-2xl sm:p-12"
            data-testid="guided-leave"
          >
            <p className="font-heading text-2xl font-bold text-navy">
              Ne vous inquiétez pas, on garde tout pour vous.
            </p>
            <p className="mt-2 text-slate-600">
              Vos réponses sont enregistrées. Revenez quand vous voulez : vous
              reprendrez à la question {pos + 1}, depuis cette offre ou depuis «
              Mes candidatures ».
              {days !== null &&
                days > 2 &&
                " On vous enverra un petit rappel avant la date limite."}
            </p>
            <div className="mt-6 grid gap-2 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => goBackToSearch()}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-navy px-4 py-3 font-semibold text-white"
                data-testid="guided-back-search"
              >
                <Search className="size-4" aria-hidden /> Retour à mes
                recherches
              </button>
              <Link
                href="/dashboard/candidatures"
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-white px-4 py-3 font-semibold text-navy ring-1 ring-slate-300"
              >
                <FolderOpen className="size-4" aria-hidden /> Mes candidatures
              </Link>
            </div>
            <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-sm">
              <button
                type="button"
                onClick={() => setLeaving(false)}
                className="font-semibold text-teal-700 underline"
              >
                Finalement, je continue
              </button>
              <button
                type="button"
                onClick={onClose}
                className="font-semibold text-slate-500 underline"
                data-testid="guided-see-all"
              >
                Voir toute ma candidature
              </button>
            </div>
          </div>
        ) : (
          <div className="flex w-full max-w-7xl flex-col items-center gap-6 lg:flex-row lg:items-stretch lg:justify-center">
            <div
              key={pos}
              className="animate-rise flex w-full max-w-4xl flex-1 flex-col justify-center rounded-3xl bg-white p-6 shadow-2xl sm:p-12 lg:min-h-[62vh] lg:p-14 lg:text-lg"
              data-testid={`guided-q-${q.kind}`}
            >
              {welcome && (
                <p className="mb-4 rounded-xl bg-teal-50 px-3 py-2 text-sm font-semibold text-teal-800">
                  Bon retour ! Vous reprenez là où vous vous étiez arrêté.
                </p>
              )}
              {back && away && away !== "account" && (
                <div
                  className="mb-5 rounded-2xl bg-teal-50 p-4 ring-1 ring-teal-200"
                  data-testid="guided-back"
                >
                  <p className="font-semibold text-navy">
                    {away === "deposit"
                      ? "Bon retour ! Votre dossier est-il déposé ?"
                      : q.kind === "doc"
                        ? `Bon retour ! Avez-vous pu récupérer « ${q.doc.name} » ?`
                        : "Bon retour ! On continue ?"}
                  </p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setBack(false);
                        setAway(null);
                        if (away === "deposit") {
                          trackCta("guided_deposited", path).catch(() => null);
                          log("deposited");
                          onDeposited();
                        } else yes();
                      }}
                      className="rounded-xl bg-teal-600 px-4 py-2.5 font-semibold text-white"
                      data-testid="guided-back-yes"
                    >
                      {away === "deposit"
                        ? "Oui, c'est déposé"
                        : "Oui, je l'ai"}
                    </button>
                    <button
                      type="button"
                      onClick={() => setBack(false)}
                      className="rounded-xl bg-white px-4 py-2.5 font-semibold text-navy ring-1 ring-slate-300"
                    >
                      Pas encore
                    </button>
                  </div>
                </div>
              )}
              <p className="text-xs font-bold tracking-wide text-teal-700 uppercase">
                Étape {step} sur 3 · {stepLabel}
              </p>

              {q.kind === "doc" && (
                <>
                  <h2 className="mt-2 font-heading text-2xl font-bold text-navy sm:text-4xl">
                    Avez-vous ce document ?
                  </h2>
                  <p className="mt-3 rounded-2xl bg-slate-50 px-5 py-4 text-xl font-semibold text-navy ring-1 ring-slate-200 lg:text-2xl">
                    {q.doc.name}
                  </p>
                  {(() => {
                    const r = docRequirement(q.doc.name);
                    const label = r === "required" ? "Obligatoire" : r === "conditional" ? "Seulement si vous êtes concerné" : "Conseillé, pas obligatoire";
                    const hint =
                      r === "required"
                        ? "Sans cette pièce, l'acheteur peut écarter votre dossier."
                        : r === "conditional"
                          ? "L'annonce ne la demande que dans certains cas : lisez la condition ci-dessus."
                          : "Elle n'est pas exigée, mais elle peut vous faire gagner des points.";
                    return (
                      <p className="mt-2 text-sm text-slate-600" data-testid="guided-requirement">
                        <span className={cn("mr-2 inline-block rounded-full px-2.5 py-0.5 text-xs font-bold", r === "required" ? "bg-navy text-white" : r === "conditional" ? "bg-sky-100 text-sky-900" : "bg-teal-100 text-teal-900")}>
                          {label}
                        </span>
                        {hint}
                      </p>
                    );
                  })()}
                  {(q.doc.action === "dc1" || q.doc.action === "dc2") && !isDone(q) && !no && (
                    <div className="mt-3 rounded-2xl bg-teal-50 p-4 text-navy ring-1 ring-teal-200" data-testid="guided-prefilled">
                      <p className="font-semibold">
                        Bonne nouvelle : votre {q.doc.action === "dc1" ? "DC1" : "DC2"} est déjà pré-rempli avec votre fiche entreprise.
                      </p>
                      <p className="mt-1 text-sm text-slate-700">
                        Vous n&apos;avez qu&apos;à vérifier, compléter les cases vides et signer. Quelques minutes suffisent.
                      </p>
                      <button
                        type="button"
                        onClick={() => { trackCta(`guided_prefilled_${q.doc.action}`, path).catch(() => null); onForm(q.doc.action as Form); }}
                        className="mt-3 inline-flex items-center gap-2 rounded-xl bg-teal-700 px-4 py-2.5 font-semibold text-white"
                      >
                        <PenLine className="size-4" aria-hidden /> Ouvrir mon {q.doc.action === "dc1" ? "DC1" : "DC2"} pré-rempli
                      </button>
                    </div>
                  )}
                  {(() => {
                    const k = docKind(q.doc.name);
                    const r = k ? reused?.[k] : undefined;
                    if (!r || isDone(q)) return null;
                    return (
                      <div className="mt-3 rounded-2xl bg-teal-50 p-4 text-navy ring-1 ring-teal-200" data-testid="guided-reused">
                        <p className="font-semibold">
                          Vous l&apos;avez déjà fourni pour « {r.offer.length > 70 ? `${r.offer.slice(0, 70)}…` : r.offer} » le{" "}
                          {new Date(r.at).toLocaleDateString("fr-FR")}.
                        </p>
                        <p className="mt-1 text-sm text-slate-700">
                          Le même document convient{r.validity ? ` ${r.validity}` : ""}. Inutile de le refaire : réutilisez-le.
                        </p>
                        <button
                          type="button"
                          onClick={() => { trackCta("guided_reused_doc", path).catch(() => null); yes(); }}
                          className="mt-3 rounded-xl bg-teal-700 px-4 py-2.5 font-semibold text-white"
                        >
                          Oui, je réutilise le même
                        </button>
                      </div>
                    );
                  })()}
                </>
              )}
              {q.kind === "account" && (
                <>
                  <h2 className="mt-2 font-heading text-2xl font-bold text-navy sm:text-4xl">
                    Avez-vous un compte sur {site.name.split(" (")[0]} ?
                  </h2>
                  <p className="mt-2 text-slate-600">
                    C&apos;est le site où l&apos;acheteur reçoit les dossiers.
                  </p>
                </>
              )}
              {q.kind === "deposit" && (
                <>
                  <h2 className="mt-2 font-heading text-2xl font-bold text-navy sm:text-4xl">
                    Dernière étape : déposez votre dossier
                  </h2>
                  <p className="mt-2 text-slate-600">{site.deposit}</p>
                  <PreDepositCheck
                    missing={questions
                      .map((x, i) => ({ x, i }))
                      .filter(({ x }) => x.kind !== "deposit" && !isDone(x))
                      .map(({ x, i }) => ({ i, label: x.kind === "doc" ? x.doc.name : `Votre compte sur ${site.name}` }))}
                    checks={checks}
                    onGo={go}
                  />
                  {findInfo && (
                    <div
                      className="mt-4 rounded-2xl bg-slate-50 p-4 ring-1 ring-slate-200"
                      data-testid="guided-find-info"
                    >
                      <p className="text-sm font-semibold text-navy">
                        Pour retrouver l&apos;annonce sur le site de
                        l&apos;acheteur, copiez son numéro :
                      </p>
                      {findInfo}
                    </div>
                  )}
                  <a
                    href={depositHref}
                    target="_blank"
                    rel="noopener noreferrer nofollow"
                    onClick={() => {
                      onDeposit();
                      leave("deposit");
                      trackCta("guided_deposit_open", path).catch(() => null);
                    }}
                    className="btn-shine mt-5 flex items-center justify-center gap-2 rounded-2xl bg-navy px-5 py-4 text-lg font-bold text-white"
                    data-testid="guided-deposit-link"
                  >
                    <ExternalLink className="size-5" aria-hidden /> Ouvrir
                    l&apos;annonce officielle et déposer
                  </a>
                  <ComeBack />
                  <button
                    type="button"
                    onClick={() => {
                      trackCta("guided_deposited", path).catch(() => null);
                      log("deposited");
                      onDeposited();
                    }}
                    className="mt-3 flex w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-teal to-electric px-5 py-4 text-lg font-bold text-navy shadow-lg shadow-teal/25"
                    data-testid="guided-deposited"
                  >
                    <Check className="size-5" aria-hidden /> C&apos;est déposé
                  </button>
                  <p className="mt-3 text-center text-sm text-slate-600" data-testid="guided-result-watch">
                    Ensuite, on surveille le résultat pour vous et on vous prévient dès qu&apos;il est publié.
                  </p>
                </>
              )}

              {notes && (
                <div className="mt-3 text-sm" data-testid="guided-notes">
                  {notes(q)}
                </div>
              )}
              {q.kind !== "deposit" && !no && (
                <div className="mt-6 grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={yes}
                    className={cn(
                      "rounded-2xl px-4 py-6 text-xl font-bold ring-2 transition",
                      isDone(q)
                        ? "bg-teal-50 text-teal-800 ring-teal-500"
                        : "bg-white text-navy ring-slate-300 hover:ring-teal-500",
                    )}
                    data-testid="guided-yes"
                  >
                    {q.kind === "doc" ? "Oui, je l'ai" : "Oui, c'est fait"}
                  </button>
                  <button
                    type="button"
                    onClick={answerNo}
                    className="rounded-2xl bg-white px-4 py-6 text-xl font-bold text-navy ring-2 ring-slate-300 transition hover:ring-rose-400"
                    data-testid="guided-no"
                  >
                    Non
                  </button>
                </div>
              )}

              {no && q.kind === "doc" && (
                <NoDoc
                  doc={q.doc}
                  depositHref={depositHref}
                  onMemoir={onMemoir}
                  onForm={onForm}
                  onNext={() => go(pos + 1)}
                  onAway={() => leave("doc")}
                />
              )}
              {no && q.kind === "account" && (
                <div
                  className="mt-6 rounded-2xl bg-teal-50/60 p-5 ring-1 ring-teal/30"
                  data-testid="guided-no-account"
                >
                  <p className="font-semibold text-navy">
                    Pas de souci, ça prend 5 minutes.
                  </p>
                  <p className="mt-1 text-sm text-slate-700">{site.account}</p>
                  {!accountLeft ? (
                    <>
                      <a
                        href={site.signup ?? depositHref}
                        target="_blank"
                        rel="noopener noreferrer nofollow"
                        onClick={() => {
                          onAccountLeave();
                          setAccountLeft(true);
                          leave("account");
                        }}
                        className="mt-4 inline-flex items-center gap-2 rounded-xl bg-navy px-4 py-3 font-semibold text-white"
                      >
                        <ExternalLink className="size-4" aria-hidden /> Créer
                        mon compte sur {site.name.split(" (")[0]}
                      </a>
                      <ComeBack />
                    </>
                  ) : (
                    <div className="mt-4">
                      <p className="font-semibold text-navy">
                        Vous revenez du site de l&apos;acheteur : votre compte
                        est-il créé ?
                      </p>
                      <div className="mt-2 flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={yes}
                          className="rounded-xl bg-teal-600 px-4 py-2.5 font-semibold text-white"
                        >
                          Oui, c&apos;est fait
                        </button>
                        <button
                          type="button"
                          onClick={quit}
                          className="rounded-xl bg-white px-4 py-2.5 font-semibold text-navy ring-1 ring-slate-300"
                        >
                          Pas encore, je le finis plus tard
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}

              <div className="mt-8 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4 text-sm">
                <button
                  type="button"
                  disabled={pos === 0}
                  onClick={() => go(pos - 1)}
                  className="inline-flex items-center gap-1.5 font-semibold text-slate-500 disabled:opacity-30"
                >
                  <ArrowLeft className="size-4" aria-hidden /> Question
                  précédente
                </button>
                <div className="flex flex-wrap gap-x-4 gap-y-1">
                  <button
                    type="button"
                    onClick={quit}
                    className="font-semibold text-slate-500 hover:text-navy"
                    data-testid="guided-later"
                  >
                    Je continue plus tard
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      log("withdraw");
                      onWithdraw();
                    }}
                    className="inline-flex items-center gap-1 font-semibold text-slate-400 hover:text-rose-700"
                  >
                    <XCircle className="size-4" aria-hidden /> Ne
                    m&apos;intéresse plus
                  </button>
                </div>
                <p className="mt-3 text-center text-sm text-slate-500">
                  Marché trop gros pour vous ?{" "}
                  <a href={subcontractHref ?? "/dashboard/sous-traitance"} className="font-semibold text-teal-700 underline" data-testid="guided-subcontract">
                    Proposez-vous en sous-traitance aux entreprises qui gagnent ce type de marché dans ce département
                  </a>
                </p>
              </div>
            </div>

            {!tipHidden && (
              <aside
                className="animate-rise relative w-full max-w-4xl self-start rounded-2xl bg-navy p-6 text-base leading-relaxed text-white shadow-2xl lg:mt-14 lg:w-[380px] lg:max-w-none"
                data-testid="guided-tip"
              >
                <span
                  aria-hidden
                  className="absolute top-8 -left-2 hidden border-8 border-transparent border-r-navy border-l-0 lg:block"
                />
                <p className="flex items-center gap-2 font-bold">
                  <Lightbulb className="size-4 text-teal" aria-hidden />{" "}
                  {tip.title}
                </p>
                <p className="mt-2 text-white/90">{tip.text}</p>
                {pos === 0 && (
                  <p className="mt-2 text-white/90">
                    Répondez « Non » sans crainte : on vous propose aussitôt une
                    solution.
                  </p>
                )}
                <button
                  type="button"
                  onClick={() => setTipHidden(true)}
                  className="mt-3 rounded-lg bg-teal px-3 py-1.5 font-bold text-navy"
                >
                  J&apos;ai compris
                </button>
              </aside>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

/** « Non » à une pièce : la solution adaptée, tout de suite. */
function NoDoc({
  doc,
  depositHref,
  onMemoir,
  onForm,
  onNext,
  onAway,
}: {
  doc: DepositDoc;
  depositHref: string;
  onMemoir: () => void;
  onForm: (f: Form) => void;
  onNext: () => void;
  onAway: () => void;
}) {
  const a = doc.action;
  const fill =
    a === "dc1" ||
    a === "dc2" ||
    a === "refs" ||
    a === "delegation" ||
    a === "staff" ||
    a === "equipment" ||
    a === "turnover";
  return (
    <div
      className="mt-6 rounded-2xl bg-teal-50/60 p-5 ring-1 ring-teal/30"
      data-testid="guided-no-doc"
    >
      <p className="font-semibold text-navy">
        Pas de souci, voici quoi faire :
      </p>
      {a === "ae" && (
        <div className="mt-1" data-testid="guided-ae-later">
          <p className="text-sm text-slate-700">
            C&apos;est normal à ce stade : l&apos;acte d&apos;engagement se remplit en dernier, une fois votre prix
            fixé. Continuez, on vous le rappelle juste avant le dépôt.
          </p>
          <button
            type="button"
            onClick={onNext}
            className="mt-3 inline-flex items-center gap-2 rounded-xl bg-teal-700 px-4 py-3 font-semibold text-white"
            data-testid="guided-ae-continue"
          >
            Continuer, je le remplirai juste avant le dépôt
          </button>
          <p className="mt-4 text-sm font-semibold text-navy">Ou dès maintenant :</p>
        </div>
      )}
      {a && FORM_GUIDE[a] && (
        <div className="mt-2 rounded-xl bg-white/80 p-3 text-sm text-slate-700 ring-1 ring-slate-200" data-testid="guided-form-guide">
          <p>
            <strong className="text-navy">À quoi il sert : </strong>
            {FORM_GUIDE[a].why}
          </p>
          <ol className="mt-2 list-decimal space-y-1 pl-5">
            {FORM_GUIDE[a].steps.map((st) => (
              <li key={st}>{st}</li>
            ))}
          </ol>
        </div>
      )}
      {a === "memoir" ? (
        <>
          <p className="mt-1 text-sm text-slate-700">
            Le mémoire technique, c&apos;est la présentation de votre
            organisation et des moyens que vous utiliserez pour ce marché.
            L&apos;acheteur s&apos;en sert pour noter votre offre.
          </p>
          <p className="mt-2 text-sm text-slate-700">
            On le prépare ensemble, une question simple à la fois. On commence
            par vos moyens humains (qui fera le travail), puis votre matériel,
            votre méthode et vos références. On met en forme et on crée le PDF.
          </p>
          <button
            type="button"
            onClick={onMemoir}
            className="mt-4 inline-flex items-center gap-2 rounded-xl bg-navy px-4 py-3 font-semibold text-white"
            data-testid="guided-memoir"
          >
            <PenLine className="size-4" aria-hidden /> Commencer : mes moyens
            humains
          </button>
        </>
      ) : fill ? (
        <>
          <p className="mt-1 text-sm text-slate-700">
            On le remplit avec vous ici, en
            quelques minutes : la plupart des cases viennent déjà de votre fiche
            entreprise, vous n&apos;avez qu&apos;à vérifier.
          </p>
          <button
            type="button"
            onClick={() => onForm(a as Form)}
            className="mt-4 inline-flex items-center gap-2 rounded-xl bg-navy px-4 py-3 font-semibold text-white"
            data-testid="guided-fill"
          >
            <PenLine className="size-4" aria-hidden /> Le remplir maintenant
          </button>
        </>
      ) : a === "ae" || a === "quote" ? (
        <>
          <p className="mt-1 text-sm text-slate-700">
            Si l&apos;acheteur fournit son modèle, c&apos;est le sien qu&apos;il
            faut rendre, rempli. Sinon, on vous aide à le préparer.
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => onForm(a)}
              className="inline-flex items-center gap-2 rounded-xl bg-navy px-4 py-3 font-semibold text-white"
            >
              <PenLine className="size-4" aria-hidden /> Le préparer ici
            </button>
            <a
              href={depositHref}
              target="_blank"
              rel="noopener noreferrer nofollow"
              onClick={onAway}
              className="inline-flex items-center gap-2 rounded-xl bg-white px-4 py-3 font-semibold text-navy ring-1 ring-slate-300"
            >
              <ExternalLink className="size-4" aria-hidden /> Voir le dossier de
              l&apos;acheteur
            </a>
          </div>
          <ComeBack />
        </>
      ) : a === "dce" ? (
        <>
          <p className="mt-1 text-sm text-slate-700">
            Ce modèle est dans le dossier de l&apos;acheteur (le « DCE ») :
            téléchargez-le sur l&apos;annonce officielle, puis remplissez-le.
          </p>
          <a
            href={depositHref}
            target="_blank"
            rel="noopener noreferrer nofollow"
            onClick={onAway}
            className="mt-4 inline-flex items-center gap-2 rounded-xl bg-navy px-4 py-3 font-semibold text-white"
          >
            <ExternalLink className="size-4" aria-hidden /> Télécharger le
            dossier de l&apos;acheteur
          </a>
          <ComeBack />
        </>
      ) : doc.link ? (
        <>
          <a
            href={doc.link.href}
            target="_blank"
            rel="noopener noreferrer nofollow"
            onClick={onAway}
            className="mt-3 inline-flex items-center gap-2 rounded-xl bg-navy px-4 py-3 font-semibold text-white"
          >
            <ExternalLink className="size-4" aria-hidden /> {doc.link.label}
          </a>
          <ComeBack />
        </>
      ) : (
        <p className="mt-1 text-sm text-slate-700">
          Mettez-le de côté pour plus tard : il reste dans votre liste, et on
          vous le rappellera avant la date limite.
        </p>
      )}
      <button
        type="button"
        onClick={onNext}
        className="mt-4 block text-sm font-semibold text-teal-700 underline"
        data-testid="guided-skip"
      >
        Je m&apos;en occupe plus tard : question suivante
      </button>
    </div>
  );
}

/** Vérification du dossier avant le dépôt : ce qui manque encore, puis les erreurs qui font refuser une offre. */
function PreDepositCheck({
  missing,
  checks,
  onGo,
}: {
  missing: { i: number; label: string }[];
  checks: { ok: boolean; label: string }[];
  onGo: (i: number) => void;
}) {
  const alerts = checks.filter((c) => !c.ok);
  const ready = missing.length === 0 && alerts.length === 0;
  return (
    <div
      className={cn("mt-4 rounded-2xl p-4 ring-1", ready ? "bg-teal-50/60 ring-teal/30" : "bg-slate-50 ring-slate-300")}
      data-testid="guided-pre-check"
    >
      <p className="font-semibold text-navy">
        {ready ? "Vérification de votre dossier : tout est prêt" : "Vérification de votre dossier avant le dépôt"}
      </p>
      {missing.length > 0 && (
        <>
          <p className="mt-1 text-sm text-slate-700">Pas encore prêt :</p>
          <ul className="mt-1 space-y-1 text-sm">
            {missing.map((m) => (
              <li key={m.i} className="flex items-center justify-between gap-2">
                <span className="text-navy">• {m.label}</span>
                <button type="button" onClick={() => onGo(m.i)} className="shrink-0 font-semibold text-teal-700 underline">
                  Y aller
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
      {alerts.length > 0 && (
        <ul className="mt-2 space-y-1 text-sm text-navy">
          {alerts.map((c) => (
            <li key={c.label}>• {c.label}</li>
          ))}
        </ul>
      )}
      <p className="mt-3 text-sm font-semibold text-navy">Avant d&apos;envoyer, vérifiez aussi :</p>
      <ul className="mt-1 list-disc space-y-0.5 pl-5 text-sm text-slate-700">
        <li>le même prix total dans l&apos;acte d&apos;engagement et dans votre devis ou tableau de prix ;</li>
        <li>les documents signés (DC1, acte d&apos;engagement) et datés ;</li>
        <li>des fichiers en PDF, aux noms clairs (ex. « DC1 - nom de l&apos;entreprise ») ;</li>
        <li>les attestations datées de moins de 6 mois (Kbis : moins de 3 mois).</li>
      </ul>
    </div>
  );
}

/** Sous chaque lien vers un autre site : on rappelle de revenir ici pour terminer. */
function ComeBack() {
  return (
    <p
      className="mt-3 flex items-start gap-2 rounded-xl bg-white/70 px-3 py-2 text-sm text-slate-700 ring-1 ring-slate-200"
      data-testid="guided-come-back"
    >
      <ArrowLeft className="mt-0.5 size-4 shrink-0 text-teal-700" aria-hidden />
      <span>
        Le site s&apos;ouvre dans un nouvel onglet.{" "}
        <strong className="text-navy">
          Gardez cette page ouverte et revenez ici ensuite
        </strong>{" "}
        : on reprend la suite avec vous, rien n&apos;est perdu.
      </span>
    </p>
  );
}
