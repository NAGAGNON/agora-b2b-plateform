"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { ArrowRight, CheckCircle2, Gift, Mail, MapPin, PhoneCall, Users } from "lucide-react";
import type { GiftResult } from "@/app/actions/gifts";

type Props = {
  company: string;
  firstName: string | null;
  mode: "NEW" | "KEEP";
  /** Prix d'une campagne d'un mois, avant et après réduction (« 249 € »). */
  price: { full: string; reduced: string };
  who: string | null;
  region: string | null;
  claimed: boolean;
  canClaim: boolean;
  /** Information manquante : la campagne ne saurait pas à qui, ou où, écrire. */
  missing: "métier" | "ville" | null;
  claim: () => Promise<GiftResult>;
};

const FLAKES = Array.from({ length: 26 }, (_, i) => ({ left: (i * 37) % 100, size: 3 + (i % 4) * 2, delay: -((i * 1.7) % 12), duration: 9 + (i % 5) * 2 }));
const BITS = Array.from({ length: 34 }, (_, i) => {
  const angle = (i / 34) * Math.PI * 2;
  const r = 130 + (i % 5) * 38;
  return { x: Math.round(Math.cos(angle) * r), y: Math.round(Math.sin(angle) * r * 0.8 - 90), rot: (i * 47) % 360, c: ["#ffffff", "#3ddbc6", "#99f6e4", "#14c2ad"][i % 4]!, w: 6 + (i % 3) * 3 };
});

/** Cadeau de Noël : la boîte s'ouvre d'un clic, le cadeau s'explique en une phrase, un seul bouton l'active. */
export function GiftBox(p: Props) {
  const [step, setStep] = useState<"closed" | "open" | "done">(p.claimed ? "done" : "closed");
  const [error, setError] = useState<string | null>(null);
  const [mode, setMode] = useState(p.mode);
  const [pending, start] = useTransition();
  const keep = mode === "KEEP";
  const activate = () =>
    start(async () => {
      setError(null);
      const r = await p.claim();
      if (!r.ok) return setError(r.error);
      setMode(r.mode);
      setStep("done");
    });

  return (
    <section className="gift-scene relative isolate overflow-hidden rounded-3xl px-5 py-10 text-white shadow-xl sm:px-10 sm:py-14" data-testid="gift" data-step={step} aria-live="polite">
      <div aria-hidden className={`pointer-events-none absolute inset-0 -z-10 transition-opacity duration-700 ${step === "closed" ? "" : "opacity-25"}`}>
        {FLAKES.map((f, i) => (
          <span key={i} className="gift-flake" style={{ left: `${f.left}%`, width: f.size, height: f.size, animationDelay: `${f.delay}s`, animationDuration: `${f.duration}s` }} />
        ))}
      </div>

      {step === "closed" && (
        <div className="mx-auto flex max-w-xl flex-col items-center text-center">
          <p className="text-sm font-bold tracking-wide text-teal-300 uppercase">Joyeux Noël{p.firstName ? `, ${p.firstName}` : ""}</p>
          <h1 className="mt-2 text-3xl leading-tight font-extrabold text-white sm:text-4xl">Un cadeau attend {p.company}</h1>
          <button type="button" onClick={() => setStep("open")} className="gift-button group mt-6 rounded-3xl p-3" aria-label="Ouvrir mon cadeau">
            <Box />
          </button>
          <button
            type="button"
            onClick={() => setStep("open")}
            className="mt-6 inline-flex min-h-14 items-center gap-2 rounded-2xl bg-white px-8 text-lg font-bold text-teal-800 shadow-lg transition hover:-translate-y-0.5 hover:bg-teal-50"
            data-testid="gift-open"
          >
            <Gift className="size-6" aria-hidden /> Ouvrir mon cadeau
          </button>
        </div>
      )}

      {step === "open" && (
        <div className="mx-auto grid max-w-4xl items-center gap-8 lg:grid-cols-[auto_1fr]">
          <div className="relative mx-auto">
            <Box open />
            <div aria-hidden className="absolute top-1/2 left-1/2">
              {BITS.map((b, i) => (
                <span key={i} className="gift-bit" style={{ width: b.w, height: b.w * 0.6, background: b.c, ["--x" as string]: `${b.x}px`, ["--y" as string]: `${b.y}px`, ["--r" as string]: `${b.rot}deg` }} />
              ))}
            </div>
          </div>
          <div className="animate-rise" style={{ animationDelay: "350ms" }}>
            <p className="text-sm font-bold tracking-wide text-teal-300 uppercase">Votre cadeau</p>
            <h1 className="mt-2 text-3xl leading-tight font-extrabold text-white sm:text-4xl">{keep ? "Votre prochaine campagne à moitié prix" : "Une campagne offerte, et la suivante à moitié prix"}</h1>
            <p className="mt-3 text-lg leading-relaxed text-white/90">
              Chaque jour de la semaine, du lundi au vendredi, nous présentons {p.company} à de nouvelles entreprises. {keep ? "Votre campagne actuelle est offerte jusqu'au 14 janvier." : "C'est offert jusqu'au 14 janvier."}
            </p>
            {!keep && !p.missing && (
              <ul className="mt-5 space-y-2.5">
                {p.who && <Line icon={Users}>À qui : {p.who}</Line>}
                <Line icon={MapPin}>Où : près de chez vous{p.region ? `, dans votre région (${p.region})` : ""}</Line>
              </ul>
            )}
            <div className="mt-5 flex items-center gap-4 rounded-2xl bg-white/10 p-4 ring-1 ring-white/20">
              <span className="flex h-16 shrink-0 items-center justify-center rounded-2xl bg-white px-3 font-heading text-2xl font-extrabold whitespace-nowrap text-teal-800">−50 %</span>
              <p className="text-base leading-snug text-white">
                Pour continuer un mois de plus : <strong className="whitespace-nowrap text-white">{p.price.reduced} HT</strong> au lieu de <span className="whitespace-nowrap">{p.price.full}</span>.
                <span className="block text-sm text-white/80">À utiliser entre le 15 janvier et le 15 février. Rien à payer ni à décider aujourd&apos;hui.</span>
              </p>
            </div>
            {p.missing ? (
              <Link href="/dashboard/entreprise" className={CTA}>
                J&apos;indique {p.missing === "ville" ? "ma ville" : "mon métier"} d&apos;abord <ArrowRight className="size-5" aria-hidden />
              </Link>
            ) : p.canClaim ? (
              <button type="button" onClick={activate} disabled={pending} className={CTA} data-testid="gift-claim">
                {pending ? "Un instant…" : keep ? "Je garde ma réduction" : "Je lance ma campagne"} <ArrowRight className="size-5" aria-hidden />
              </button>
            ) : (
              <p className="mt-6 rounded-2xl bg-white/10 p-4 text-white ring-1 ring-white/20">Demandez à l&apos;administrateur de votre entreprise d&apos;ouvrir cette page : lui seul peut activer le cadeau.</p>
            )}
            {error && (
              <p role="alert" className="mt-4 rounded-xl bg-white p-3 font-semibold text-red-700">
                {error}
              </p>
            )}
          </div>
        </div>
      )}

      {step === "done" && (
        <div className="mx-auto max-w-3xl text-center">
          <span className="mx-auto flex size-20 animate-pop items-center justify-center rounded-full bg-white text-teal-700 shadow-lg">
            <CheckCircle2 className="size-11" aria-hidden />
          </span>
          <h1 className="mt-5 text-3xl leading-tight font-extrabold text-white sm:text-4xl">{keep ? "C'est fait, votre réduction est gardée" : "C'est parti, votre campagne est lancée"}</h1>
          <p className="mt-3 text-lg text-white/90">Votre campagne est offerte jusqu&apos;au 14 janvier. Votre réduction de 50 % vous attendra pour la suite.</p>
          <ol className="mt-8 grid gap-3 text-left sm:grid-cols-3">
            <Step icon={Mail} title="Nous écrivons pour vous">
              Du lundi au vendredi, sauf les jours fériés.
            </Step>
            <Step icon={Users} title="Une entreprise répond">
              Vous recevez un e-mail avec son nom et ses coordonnées.
            </Step>
            <Step icon={PhoneCall} title="Vous l'appelez">
              Le jour même si possible : c&apos;est là que tout se joue.
            </Step>
          </ol>
          <Link href="/dashboard/visibilite" className={CTA} data-testid="gift-follow">
            Suivre ma campagne <ArrowRight className="size-5" aria-hidden />
          </Link>
        </div>
      )}
    </section>
  );
}

const CTA =
  "mt-7 inline-flex min-h-14 items-center justify-center gap-2 rounded-2xl bg-white px-7 text-lg font-bold text-teal-800 shadow-lg transition hover:-translate-y-0.5 hover:bg-teal-50 disabled:opacity-70";

function Line({ icon: Icon, children }: { icon: typeof Users; children: React.ReactNode }) {
  return (
    <li className="flex items-start gap-3 text-base text-white">
      <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-lg bg-white/15">
        <Icon className="size-4" aria-hidden />
      </span>
      <span>{children}</span>
    </li>
  );
}

function Step({ icon: Icon, title, children }: { icon: typeof Users; title: string; children: React.ReactNode }) {
  return (
    <li className="rounded-2xl bg-white/10 p-4 ring-1 ring-white/20">
      <Icon className="size-6 text-teal-300" aria-hidden />
      <p className="mt-2 font-bold text-white">{title}</p>
      <p className="mt-1 text-sm leading-relaxed text-white/85">{children}</p>
    </li>
  );
}

/** Boîte cadeau dessinée : blanche, ruban vert. Le couvercle se soulève à l'ouverture. */
function Box({ open = false }: { open?: boolean }) {
  return (
    <svg viewBox="0 0 260 250" className={`gift-box h-56 w-auto overflow-visible sm:h-64 ${open ? "is-open mt-8" : ""}`} aria-hidden>
      <defs>
        <linearGradient id="gb-side" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="1" stopColor="#d5efe9" />
        </linearGradient>
        <linearGradient id="gb-ribbon" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#3ddbc6" />
          <stop offset="1" stopColor="#0d9488" />
        </linearGradient>
        <radialGradient id="gb-glow">
          <stop offset="0" stopColor="#ffffff" stopOpacity=".95" />
          <stop offset="1" stopColor="#99f6e4" stopOpacity="0" />
        </radialGradient>
      </defs>
      <ellipse cx="130" cy="236" rx="96" ry="9" fill="#02231d" opacity=".45" />
      <ellipse className="gift-glow" cx="130" cy="112" rx="112" ry="74" fill="url(#gb-glow)" />
      <path d="M46 116h168v104a12 12 0 0 1-12 12H58a12 12 0 0 1-12-12z" fill="url(#gb-side)" />
      <path d="M46 116h168v12H46z" fill="#0b5d4e" opacity=".14" />
      <path d="M114 116h32v116h-32z" fill="url(#gb-ribbon)" />
      <g className="gift-lid">
        <rect x="34" y="82" width="192" height="38" rx="9" fill="#ffffff" />
        <rect x="34" y="110" width="192" height="10" rx="5" fill="#0b5d4e" opacity=".1" />
        <rect x="112" y="82" width="36" height="38" fill="url(#gb-ribbon)" />
        <path d="M128 82C104 82 66 74 66 48c0-20 26-24 42-4 12 14 18 28 20 38z" fill="url(#gb-ribbon)" />
        <path d="M132 82c24 0 62-8 62-34 0-20-26-24-42-4-12 14-18 28-20 38z" fill="url(#gb-ribbon)" />
        <path d="M122 76c-14-2-40-8-42-26 10-8 30 6 42 26zM138 76c14-2 40-8 42-26-10-8-30 6-42 26z" fill="#0b5d4e" opacity=".35" />
        <rect x="118" y="66" width="24" height="22" rx="8" fill="#14c2ad" />
      </g>
    </svg>
  );
}
