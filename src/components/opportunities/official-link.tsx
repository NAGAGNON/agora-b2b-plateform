"use client";

import Link from "next/link";
import { useEffect, useState, useTransition } from "react";
import { ExternalLink, Sparkles } from "lucide-react";
import { answerApplicationPrompt } from "@/app/actions/applications";
import { toggleFavorite } from "@/app/actions/engagement";

/**
 * « Voir l'annonce officielle » : au retour sur l'onglet LinkPro après l'avoir ouverte, une carte remplace
 * le bouton (une seule fois par offre, aucune fenêtre qui surgit) : « Elle vous intéresse ? » → postuler guidé
 * ou « Pas pour moi ». Sans connexion, la carte propose l'inscription.
 */
export function OfficialLink({ opportunityId, applyHref, started, saved, signedIn, className }: { opportunityId: string; applyHref: string; started: boolean; saved: boolean; signedIn: boolean; className: string }) {
  const key = `lp-official-${opportunityId}`;
  const [phase, setPhase] = useState<"idle" | "away" | "ask" | "done">("idle");
  const [pending, start] = useTransition();
  const [kept, setKept] = useState(saved);

  useEffect(() => {
    if (phase !== "away") return;
    const back = () => {
      if (document.visibilityState !== "visible") return;
      let seen = false;
      try {
        seen = localStorage.getItem(key) === "1";
        localStorage.setItem(key, "1");
      } catch {}
      setPhase(seen ? "idle" : "ask");
    };
    document.addEventListener("visibilitychange", back);
    window.addEventListener("focus", back);
    return () => {
      document.removeEventListener("visibilitychange", back);
      window.removeEventListener("focus", back);
    };
  }, [phase, key]);

  const link = (
    <a href={`/go/${opportunityId}`} target="_blank" rel="noopener noreferrer nofollow" className={className} data-testid="official-link" onClick={() => setPhase("away")}>
      Voir l&apos;annonce officielle <ExternalLink className="size-4" aria-hidden />
    </a>
  );
  if (phase !== "ask") return phase === "done" ? null : link;
  return (
    <div className="mt-3 rounded-2xl bg-teal-50 p-4 ring-1 ring-teal-200" data-testid="official-return" role="status">
      <p className="flex items-center gap-2 font-heading font-bold text-navy">
        <Sparkles className="size-4 text-teal-600" aria-hidden /> Vous avez vu l&apos;annonce officielle : elle vous intéresse ?
      </p>
      <p className="mt-1 text-sm text-slate-700">On vous aide à postuler vite : les pièces une par une, ce que vous avez déjà, et le lien de dépôt à la fin.</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <Link href={applyHref} className="inline-flex items-center rounded-xl bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800">
          {started ? "Reprendre ma candidature" : "Je postule, guidez-moi"}
        </Link>
        {signedIn ? (
          <button
            type="button"
            disabled={pending || kept}
            onClick={() => start(async () => { const r = await toggleFavorite("opportunity", opportunityId).catch(() => null); if (r?.ok) setKept(true); })}
            className="rounded-xl bg-white px-4 py-2 text-sm font-semibold text-navy ring-1 ring-slate-300 hover:bg-slate-50 disabled:opacity-70"
          >
            {kept ? "Gardée pour plus tard ✓" : "Garder pour plus tard"}
          </button>
        ) : null}
        <button
          type="button"
          disabled={pending}
          onClick={() => start(async () => { if (signedIn) await answerApplicationPrompt(opportunityId, "NOT_FOR_ME").catch(() => null); setPhase("done"); })}
          className="rounded-xl bg-white px-4 py-2 text-sm font-semibold text-navy ring-1 ring-slate-300 hover:bg-slate-50"
        >
          Pas pour moi
        </button>
        <button type="button" onClick={() => setPhase("idle")} className="px-2 py-2 text-sm text-slate-500 underline">
          Revoir l&apos;annonce
        </button>
      </div>
    </div>
  );
}
