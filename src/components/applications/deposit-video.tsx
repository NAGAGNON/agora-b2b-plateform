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
  const play = () => {
    setPlaying(true);
    setTimeout(() => void ref.current?.play().catch(() => undefined), 0);
    trackCta("deposit_video_play", path).catch(() => null);
  };
  return (
    <section className="plan-in overflow-hidden rounded-3xl bg-white shadow-sm ring-1 ring-slate-200" data-testid="deposit-video">
      <div className="relative aspect-video w-full bg-navy">
        <video
          ref={ref}
          src="/videos/comment-deposer-v2.mp4"
          poster="/videos/comment-deposer-v2.jpg"
          preload="none"
          controls={playing}
          playsInline
          className="h-full w-full object-cover"
          onEnded={() => trackCta("deposit_video_end", path).catch(() => null)}
        />
        {!playing && (
          <button type="button" onClick={play} className="group absolute inset-0 flex flex-col items-center justify-center gap-3 bg-navy/45 text-white" aria-label="Lancer la vidéo : comment déposer votre candidature" data-testid="deposit-video-play">
            <span className="flex size-20 items-center justify-center rounded-full bg-white text-navy shadow-xl transition group-hover:scale-110 sm:size-24">
              <Play className="ml-1 size-9 fill-navy" aria-hidden />
            </span>
            <span className="rounded-full bg-navy/70 px-4 py-1.5 text-sm font-semibold sm:text-base">Voir comment ça marche · 1 min</span>
          </button>
        )}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
        <p className="font-semibold text-navy">Comment déposer votre candidature, en 1 minute</p>
        <button
          type="button"
          onClick={() => {
            try {
              localStorage.setItem(KEY, "1");
            } catch {
              // stockage indisponible
            }
            setHidden(true);
          }}
          className="inline-flex items-center gap-1.5 font-semibold text-slate-500 hover:text-navy"
          data-testid="deposit-video-hide"
        >
          <Check className="size-4" aria-hidden /> J&apos;ai compris, ne plus afficher
        </button>
      </div>
    </section>
  );
}
