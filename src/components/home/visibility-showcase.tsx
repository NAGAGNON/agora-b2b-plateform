"use client";

import Link from "next/link";
import { useState } from "react";
import { ArrowRight, Eye, MessageSquareText, Target } from "lucide-react";
import { cn } from "@/lib/cn";

/**
 * Accueil : offre « Visibilité » présentée en un visuel interactif (3 onglets), peu de texte.
 * Le graphique est une illustration (aucun chiffre affiché), pas des résultats réels.
 */
const TABS = [
  { key: "cible", icon: Target, label: "Votre cible", hint: "Métier, région, taille : vous choisissez qui découvre votre entreprise." },
  { key: "suivi", icon: Eye, label: "Le suivi", hint: "Chaque jour, voyez à qui nous vous avons présenté et qui a ouvert votre fiche." },
  { key: "reponses", icon: MessageSquareText, label: "Les réponses", hint: "Les entreprises intéressées vous écrivent directement." },
] as const;
type Key = (typeof TABS)[number]["key"];

const DAYS = ["Lun", "Mar", "Mer", "Jeu", "Ven", "Lun", "Mar", "Mer", "Jeu", "Ven"];
const SENT = [18, 26, 24, 38, 42, 47, 55, 52, 66, 74];
const OPENED = [6, 9, 8, 14, 15, 19, 22, 21, 28, 33];

function Chart() {
  const [hover, setHover] = useState<number | null>(null);
  const W = 300, H = 120, step = W / (DAYS.length - 1);
  const pts = (arr: number[]) => arr.map((v, i) => `${i * step},${H - v * 1.4}`).join(" ");
  return (
    <div>
      <svg viewBox={`0 0 ${W} ${H}`} className="h-36 w-full overflow-visible" onMouseLeave={() => setHover(null)} role="img" aria-label="Illustration : les présentations et les fiches ouvertes progressent jour après jour">
        <defs>
          <linearGradient id="vs-read" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor="#14b8a6" stopOpacity="0.35" />
            <stop offset="100%" stopColor="#14b8a6" stopOpacity="0" />
          </linearGradient>
        </defs>
        {[30, 60, 90].map((y) => <line key={y} x1="0" x2={W} y1={y} y2={y} stroke="#e2e8f0" strokeWidth="1" />)}
        <polygon points={`0,${H} ${pts(SENT)} ${W},${H}`} fill="url(#vs-read)" className="vs-draw" />
        <polyline points={pts(SENT)} fill="none" stroke="#0d9488" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" className="vs-draw" />
        <polyline points={pts(OPENED)} fill="none" stroke="#7c3aed" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" className="vs-draw" />
        {hover !== null && (
          <g>
            <line x1={hover * step} x2={hover * step} y1="0" y2={H} stroke="#94a3b8" strokeDasharray="3 3" />
            <circle cx={hover * step} cy={H - SENT[hover] * 1.4} r="4.5" fill="#0d9488" stroke="#fff" strokeWidth="2" />
            <circle cx={hover * step} cy={H - OPENED[hover] * 1.4} r="4" fill="#7c3aed" stroke="#fff" strokeWidth="2" />
          </g>
        )}
        {DAYS.map((_, i) => (
          <rect key={i} x={i * step - step / 2} y="0" width={step} height={H} fill="transparent" onMouseEnter={() => setHover(i)} onTouchStart={() => setHover(i)} />
        ))}
      </svg>
      <div className="mt-2 flex justify-between text-[10px] font-semibold text-slate-600">
        {DAYS.map((d, i) => <span key={i} className={cn(hover === i && "text-navy")}>{d}</span>)}
      </div>
      <div className="mt-3 flex flex-wrap gap-4 text-xs font-semibold text-slate-600">
        <span className="inline-flex items-center gap-1.5"><span className="h-1 w-4 rounded-full bg-teal-600" /> Entreprises présentées</span>
        <span className="inline-flex items-center gap-1.5"><span className="h-1 w-4 rounded-full bg-violet-600" /> Ont ouvert votre fiche</span>
      </div>
    </div>
  );
}

function Target_() {
  const groups = [
    { t: "Métier", items: ["BTP", "Nettoyage", "Informatique", "Transport"] },
    { t: "Région", items: ["Île-de-France", "Auvergne-Rhône-Alpes", "Occitanie"] },
    { t: "Taille", items: ["TPE", "PME", "ETI"] },
  ];
  const [on, setOn] = useState<Set<string>>(new Set(["BTP", "Île-de-France", "PME"]));
  const toggle = (x: string) => setOn((s) => { const n = new Set(s); if (n.has(x)) n.delete(x); else n.add(x); return n; });
  return (
    <div className="space-y-4">
      {groups.map((g) => (
        <div key={g.t}>
          <p className="mb-1.5 text-xs font-bold text-slate-500 uppercase">{g.t}</p>
          <div className="flex flex-wrap gap-2">
            {g.items.map((x) => (
              <button key={x} type="button" onClick={() => toggle(x)} aria-pressed={on.has(x)}
                className={cn("rounded-full px-3 py-1.5 text-sm font-semibold ring-1 transition", on.has(x) ? "bg-teal-700 text-white ring-teal-600" : "bg-white text-slate-600 ring-slate-200 hover:ring-teal-400")}>
                {x}
              </button>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

function Replies() {
  const msgs = [
    { who: "Entreprise du bâtiment", txt: "Bonjour, votre offre nous intéresse. Pouvez-vous nous rappeler ?" },
    { who: "Société de services", txt: "Pouvez-vous nous envoyer un devis pour notre site de Lyon ?" },
  ];
  return (
    <ul className="space-y-3">
      {msgs.map((m, i) => (
        <li key={i} className="vs-pop rounded-2xl bg-slate-50 p-3.5 ring-1 ring-slate-200" style={{ animationDelay: `${i * 180}ms` }}>
          <p className="text-xs font-bold text-teal-700">{m.who}</p>
          <p className="mt-1 text-sm text-slate-700">{m.txt}</p>
        </li>
      ))}
      <li className="text-xs text-slate-600">Exemples de messages, pour illustration.</li>
    </ul>
  );
}

export function VisibilityShowcase({ free, href }: { free: boolean; href: string }) {
  const [tab, setTab] = useState<Key>("suivi");
  const cur = TABS.find((t) => t.key === tab)!;
  return (
    <section aria-labelledby="visibilite-accueil" data-testid="prospection-showcase-home"
      className="relative overflow-hidden rounded-[2rem] bg-gradient-to-br from-navy via-navy-900 to-violet-900 px-5 py-10 text-white sm:px-10 sm:py-14">
      <div aria-hidden className="pointer-events-none absolute -top-24 -right-24 size-72 rounded-full bg-teal/20 blur-3xl" />
      <div className="relative grid min-w-0 items-center gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
        <div className="min-w-0">
          <p className="text-sm font-bold tracking-wide text-teal-200 uppercase">Visibilité</p>
          <h2 id="visibilite-accueil" className="mt-3 font-heading text-3xl font-extrabold text-white sm:text-4xl">
            Faites connaître votre entreprise à vos futurs clients
          </h2>
          <p className="mt-3 max-w-md text-slate-300">Chaque jour, nous la présentons aux entreprises que vous avez choisies. Vous suivez tout, simplement.</p>
          <div className="mt-6 flex flex-col gap-2 sm:max-w-sm" role="tablist" aria-label="Comment ça marche">
            {TABS.map((t) => (
              <button key={t.key} type="button" role="tab" aria-selected={tab === t.key} onClick={() => setTab(t.key)}
                className={cn("flex items-center gap-3 rounded-2xl px-4 py-3 text-left font-semibold transition", tab === t.key ? "bg-white text-navy shadow-lg" : "bg-white/5 text-white ring-1 ring-white/10 hover:bg-white/10")}>
                <t.icon className={cn("size-5", tab === t.key ? "text-teal-600" : "text-teal-200")} aria-hidden /> {t.label}
              </button>
            ))}
          </div>
          <div className="mt-7 flex flex-wrap items-center gap-4">
            <Link href={href} className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-teal to-cyan-400 px-6 py-3 font-bold text-navy shadow-lg transition hover:-translate-y-px">
              Me faire connaître <ArrowRight className="size-4" aria-hidden />
            </Link>
            {free && <span className="text-sm font-semibold text-teal-200">Gratuit pendant le lancement</span>}
          </div>
        </div>
        <div className="min-w-0 rounded-3xl bg-white p-5 text-navy shadow-2xl sm:p-6" role="tabpanel">
          <p className="mb-4 text-sm font-semibold text-slate-600">{cur.hint}</p>
          <div key={tab} className="vs-pop">
            {tab === "cible" ? <Target_ /> : tab === "suivi" ? <Chart /> : <Replies />}
          </div>
        </div>
      </div>
      <style>{`
        .vs-pop{animation:vsPop .35s ease-out both}
        @keyframes vsPop{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:none}}
        .vs-draw{stroke-dasharray:900;stroke-dashoffset:900;animation:vsDraw 1.2s ease-out forwards}
        polygon.vs-draw{stroke-dasharray:none;animation:vsPop .9s ease-out both}
        @keyframes vsDraw{to{stroke-dashoffset:0}}
        @media (prefers-reduced-motion:reduce){.vs-pop,.vs-draw{animation:none;stroke-dashoffset:0}}
      `}</style>
    </section>
  );
}
