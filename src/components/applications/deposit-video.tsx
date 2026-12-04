"use client";

import { useRef, useState } from "react";
import { Check, Play } from "lucide-react";
import { trackCta } from "@/app/actions/cta";

const KEY = "lp-hide-deposit-video";

/** « Voir comment ça marche » : la vidéo du dépôt, lancée au clic, affichée tant que la personne ne dit pas « J'ai compris ». */
export function DepositVideo({ path }: { path: string }) {
  const [hidden, setHidden] = useState(() => {
    try {
      return typeof window !== "undefined" && localStorage.getItem(KEY) === "1";
    } catch {
      return false;
    }
  });
  const [playing, setPlaying] = useState(false);
  const ref = useRef<HTMLVideoElement>(null);
  if (hidden) return null;
  const hide = () => {
    try {
      localStorage.setItem(KEY, "1");
    } catch {
      // stockage indisponible
    }
    setHidden(true);
  };
  const play = () => {
    setPlaying(true);
    setTimeout(() => void ref.current?.play().catch(() => undefined), 0);
    trackCta("deposit_video_play", path).catch(() => null);
  };
  // Fermée : une simple ligne avec une petite vignette (discrète) ; la vidéo s'agrandit seulement au clic
  if (!playing)
    return (
      <section className="plan-in flex items-center gap-3 rounded-2xl bg-white p-2 pr-4 shadow-sm ring-1 ring-slate-200" data-testid="deposit-video">
        <button type="button" onClick={play} className="group relative aspect-video w-28 shrink-0 overflow-hidden rounded-xl bg-navy sm:w-36" aria-label="Lancer la vidéo : comment déposer votre candidature" data-testid="deposit-video-play">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/videos/comment-deposer-v2.jpg" alt="" className="h-full w-full object-cover opacity-80" />
          <span className="absolute inset-0 flex items-center justify-center">
            <span className="flex size-9 items-center justify-center rounded-full bg-white text-navy shadow transition group-hover:scale-110">
              <Play className="ml-0.5 size-4 fill-navy" aria-hidden />
            </span>
          </span>
        </button>
        <div className="min-w-0 flex-1 text-sm">
          <p className="font-semibold text-navy">Comment déposer votre candidature · 1 min</p>
          <div className="mt-0.5 flex flex-wrap gap-x-3">
            <button type="button" onClick={play} className="font-semibold text-teal-700 hover:underline">Voir la vidéo</button>
            <button type="button" onClick={hide} className="text-slate-500 hover:text-navy" data-testid="deposit-video-hide">Ne plus afficher</button>
          </div>
        </div>
      </section>
    );
  return (
    <section className="plan-in overflow-hidden rounded-3xl bg-white shadow-sm ring-1 ring-slate-200" data-testid="deposit-video">
      <div className="relative aspect-video w-full bg-navy">
        <video
          ref={ref}
          src="/videos/comment-deposer-v2.mp4"
          poster="/videos/comment-deposer-v2.jpg"
          preload="none"
          controls
          playsInline
          className="h-full w-full object-cover"
          onEnded={() => trackCta("deposit_video_end", path).catch(() => null)}
        />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
        <p className="font-semibold text-navy">Comment déposer votre candidature, en 1 minute</p>
        <button
          type="button"
          onClick={hide}
          className="inline-flex items-center gap-1.5 font-semibold text-slate-500 hover:text-navy"
        >
          <Check className="size-4" aria-hidden /> J&apos;ai compris, ne plus afficher
        </button>
      </div>
    </section>
  );
}
