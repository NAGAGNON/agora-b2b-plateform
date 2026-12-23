"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ArrowRight, BellRing, CheckCircle2, Clock, Mail, Phone, ThumbsDown, X } from "lucide-react";
import { answerReturn, markReturnsSeen } from "@/app/actions/campaign-returns";
import { buttonClasses } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { cn } from "@/lib/cn";
import { callScript, replyMailto, returnTitle, telHref, type CampaignReturn } from "@/lib/campaign-returns-text";

type Me = { company: string; person: string | null };
const day = (iso: string) => new Date(iso).toLocaleDateString("fr-FR", { timeZone: "Europe/Paris", weekday: "long", day: "numeric", month: "long" });

/** Un retour, en trois gestes : contacter, quoi dire, puis indiquer la suite. */
export function ReturnSteps({ item, me, onAnswered }: { item: CampaignReturn; me: Me; onAnswered: (id: string, outcome: "TALKED" | "NO_ANSWER" | "NOT_RELEVANT") => void }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const answer = (outcome: "TALKED" | "NO_ANSWER" | "NOT_RELEVANT") =>
    start(async () => {
      setError(null);
      const r = await answerReturn(item.id, outcome).catch(() => ({ ok: false as const, error: "Connexion perdue. Réessayez." }));
      if (r.ok) onAnswered(item.id, outcome);
      else setError(r.error);
    });
  const about = [item.activity, item.city].filter(Boolean).join(" · ");
  const step = "grid size-6 shrink-0 place-items-center rounded-full bg-navy text-xs font-bold text-white";
  return (
    <div className="space-y-4">
      <div className="rounded-2xl bg-teal-50 p-4 ring-1 ring-teal-200">
        <p className="font-heading font-bold text-navy">{item.who}</p>
        {about && <p className="text-sm text-slate-600">{about}</p>}
        <p className="mt-2 text-[0.95rem] text-navy">{item.quote ? `« ${item.quote} »` : "A cliqué sur « Je souhaite être mis en relation » depuis votre fiche."}</p>
        <p className="mt-1 text-xs text-slate-600">Reçu {day(item.at)}</p>
      </div>
      <ol className="space-y-4">
        <li className="flex gap-3">
          <span className={step}>1</span>
          <div className="min-w-0 flex-1">
            <p className="font-semibold text-navy">{item.phone ? "Appelez aujourd'hui" : "Écrivez aujourd'hui"}</p>
            <div className="mt-2 flex flex-col gap-2 sm:flex-row sm:flex-wrap">
              {item.phone && (
                <a href={telHref(item.phone)} className={buttonClasses({ size: "lg" })} data-testid="return-call">
                  <Phone className="size-4" aria-hidden /> Appeler le {item.phone}
                </a>
              )}
              <a href={replyMailto(item, me.company, me.person)} className={buttonClasses({ size: "lg", variant: item.phone ? "outline" : "primary" })} data-testid="return-mail">
                <Mail className="size-4" aria-hidden /> Écrire un e-mail
              </a>
            </div>
            <p className="mt-1.5 text-sm break-all text-slate-600">{item.email}</p>
          </div>
        </li>
        <li className="flex gap-3">
          <span className={step}>2</span>
          <div className="min-w-0">
            <p className="font-semibold text-navy">Que dire ?</p>
            <p className="mt-1 text-sm text-slate-700">« {callScript(item.kind, me.company)} » Puis présentez votre prestation et proposez un devis ou un rendez-vous.</p>
          </div>
        </li>
        <li className="flex gap-3">
          <span className={step}>3</span>
          <div className="min-w-0 flex-1">
            <p className="font-semibold text-navy">Dites-nous comment ça s&apos;est passé</p>
            <div className="mt-2 flex flex-col items-stretch gap-2 sm:flex-row sm:flex-wrap sm:items-center">
              <button type="button" disabled={pending} onClick={() => answer("TALKED")} className={buttonClasses({ size: "sm", variant: "secondary" })} data-testid="return-talked">
                <CheckCircle2 className="size-4" aria-hidden /> On a échangé
              </button>
              <button type="button" disabled={pending} onClick={() => answer("NO_ANSWER")} className={buttonClasses({ size: "sm", variant: "outline" })}>
                <Clock className="size-4" aria-hidden /> Pas de réponse, à refaire demain
              </button>
              <button type="button" disabled={pending} onClick={() => answer("NOT_RELEVANT")} className={buttonClasses({ size: "sm", variant: "ghost" })}>
                <ThumbsDown className="size-4" aria-hidden /> Ça ne m&apos;intéresse pas
              </button>
            </div>
            {error && <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
          </div>
        </li>
      </ol>
    </div>
  );
}

const KEY = "lp-campaign-returns-later";
const PAUSE = 12 * 3_600_000;
/** « Plus tard » : la fenêtre ne revient pas avant 12 h, sauf si un nouveau retour est arrivé depuis. */
function postponed(ids: string): boolean {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "null") as { ids: string; at: number } | null;
    return Boolean(v && v.ids === ids && Date.now() - v.at < PAUSE);
  } catch {
    return false;
  }
}

/**
 * À la connexion, quand une entreprise a répondu à la campagne : fenêtre « appelez-la, voici comment » dans l'espace
 * du client. Ailleurs sur le site (fiches d'offres, candidatures, messagerie), un simple bandeau : rien ne s'ouvre seul.
 */
export function CampaignReturnsPrompt({ items: initial, me }: { items: CampaignReturn[]; me: Me }) {
  const pathname = usePathname();
  const router = useRouter();
  const asked = useSearchParams().get("retours") === "1";
  const [gone, setGone] = useState<string[]>([]);
  const [open, setOpen] = useState(false);
  const [bar, setBar] = useState(false);
  const items = useMemo(() => initial.filter((i) => !gone.includes(i.id)), [initial, gone]);
  const ids = items.map((i) => i.id).join(",");
  const inSpace = pathname.startsWith("/dashboard") && !/^\/dashboard\/(candidatures|messages)/.test(pathname);

  useEffect(() => {
    if (!ids) return;
    const t = setTimeout(() => {
      const later = postponed(ids);
      if (asked || (inSpace && !later)) setOpen(true);
      else setBar(!later);
    }, 400);
    return () => clearTimeout(t);
  }, [ids, inSpace, asked]);
  useEffect(() => {
    if (open && ids) void markReturnsSeen(ids.split(",")).catch(() => {});
  }, [open, ids]);

  const later = () => {
    try {
      localStorage.setItem(KEY, JSON.stringify({ ids, at: Date.now() }));
    } catch {
      /* stockage indisponible : la fenêtre pourra revenir à la prochaine page */
    }
    setOpen(false);
    setBar(false);
    if (asked) router.replace(pathname, { scroll: false });
  };
  if (!items.length || /^\/(admin|outreach|onboarding)/.test(pathname)) return null;
  const item = items[0];
  return (
    <>
      {bar && !open && !inSpace && (
        <div className="bg-navy text-white" data-testid="returns-bar">
          <div className="container-page flex items-center gap-3 py-2 text-sm">
            <BellRing className="size-4 shrink-0 text-teal-300" aria-hidden />
            <p className="min-w-0 flex-1 font-semibold">{items.length > 1 ? `${items.length} entreprises attendent votre réponse` : returnTitle(item)}</p>
            <Link href="/dashboard?retours=1" className="inline-flex shrink-0 items-center gap-1 font-bold text-teal-300 underline-offset-4 hover:underline">
              Voir <ArrowRight className="size-4" aria-hidden />
            </Link>
            <button type="button" onClick={later} aria-label="Fermer ce rappel" className="grid size-8 shrink-0 place-items-center rounded-lg hover:bg-white/10">
              <X className="size-4" aria-hidden />
            </button>
          </div>
        </div>
      )}
      <Modal
        open={open}
        onClose={later}
        className="max-w-xl"
        title={returnTitle(item)}
        description={
          <span className="inline-flex flex-wrap items-center gap-2">
            <span className="rounded-full bg-teal px-2.5 py-0.5 text-xs font-bold text-navy">Retour de votre campagne</span>
            {items.length > 1 && <span className="text-xs font-semibold text-slate-600">{items.length} retours à traiter</span>}
          </span>
        }
      >
        <div data-testid="returns-modal">
          <ReturnSteps key={item.id} item={item} me={me} onAnswered={(id) => {
            setGone((g) => [...g, id]);
            if (items.length === 1) {
              setOpen(false);
              if (asked) router.replace(pathname, { scroll: false });
            }
          }} />
          <button type="button" onClick={later} className="mt-5 w-full text-center text-sm font-semibold text-slate-600 underline-offset-4 hover:text-navy hover:underline">
            Plus tard, je le retrouve dans mon espace
          </button>
        </div>
      </Modal>
    </>
  );
}

/** Encart « à faire en premier » : reste en haut de l'espace tant qu'un retour n'a pas de suite. */
export function CampaignReturnsTodo({ items: initial, me }: { items: CampaignReturn[]; me: Me }) {
  const [gone, setGone] = useState<string[]>([]);
  const [shown, setShown] = useState<string | null>(null);
  const items = initial.filter((i) => !gone.includes(i.id));
  if (!items.length) return null;
  return (
    <section aria-labelledby="retours" className="rounded-3xl bg-white p-5 shadow-sm ring-2 ring-teal sm:p-6" data-testid="returns-todo">
      <h2 id="retours" className="flex items-center gap-3 font-heading text-xl font-bold text-navy">
        <span className="grid size-10 place-items-center rounded-2xl bg-teal text-navy" aria-hidden>
          <BellRing className="size-5" />
        </span>
        À faire en premier : {items.length > 1 ? `${items.length} entreprises attendent votre réponse` : "une entreprise attend votre réponse"}
      </h2>
      <p className="mt-2 text-sm text-slate-600">Votre campagne a fait sa part : elles vous ont répondu. À vous d&apos;appeler ou d&apos;écrire, le plus tôt est le mieux.</p>
      <ul className="mt-4 divide-y divide-slate-100">
        {items.map((r) => (
          <li key={r.id} className="py-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="font-semibold text-navy">{returnTitle(r)}</p>
                <p className="text-sm text-slate-600">{[r.activity, r.city, `reçu ${day(r.at)}`].filter(Boolean).join(" · ")}</p>
              </div>
              <button type="button" aria-expanded={shown === r.id} onClick={() => setShown(shown === r.id ? null : r.id)} className={buttonClasses({ size: "sm", variant: shown === r.id ? "outline" : "primary" })}>
                {shown === r.id ? "Fermer" : r.phone ? "Appeler ou écrire" : "Lui répondre"}
              </button>
            </div>
            <div className={cn("mt-4", shown !== r.id && "hidden")}>{shown === r.id && <ReturnSteps item={r} me={me} onAnswered={(id) => setGone((g) => [...g, id])} />}</div>
          </li>
        ))}
      </ul>
    </section>
  );
}
