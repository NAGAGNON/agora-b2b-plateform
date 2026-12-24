"use client";

import { useEffect, useRef, useState, type ImgHTMLAttributes, type ReactNode } from "react";

/** Nouveaux essais après un échec (le dernier passe les 30 s d'un blocage momentané du réseau). */
const RETRY_MS = [1_500, 5_000, 15_000, 35_000];

type Props = Omit<ImgHTMLAttributes<HTMLImageElement>, "src" | "alt" | "onError"> & { src: string; alt: string; fallbackSrc?: string; fallback?: ReactNode };

/**
 * Image qui ne reste jamais cassée : si elle ne se charge pas, l'image ou l'élément de secours prend sa place,
 * et la vraie image revient dès qu'elle répond. Le texte alternatif reste lu, mais ne s'affiche pas pendant le chargement.
 */
export function SafeImage({ src, alt, fallbackSrc, fallback = null, style, ...rest }: Props) {
  const [down, setDown] = useState(false);
  const [backupDown, setBackupDown] = useState(false);
  const returns = useRef(0);
  const ref = useRef<HTMLImageElement>(null);

  // Échec survenu avant que la page ne soit interactive : l'événement d'erreur est déjà passé
  useEffect(() => {
    const el = ref.current;
    if (el?.complete && el.naturalWidth === 0) el.dispatchEvent(new Event("error"));
  }, [src]);

  useEffect(() => {
    if (!down || returns.current >= 2) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const attempt = (n: number) => {
      if (stopped || n >= RETRY_MS.length) return;
      timer = setTimeout(() => {
        const probe = new Image();
        probe.onload = () => {
          if (stopped) return;
          returns.current++;
          setDown(false);
        };
        probe.onerror = () => attempt(n + 1);
        probe.src = src;
      }, RETRY_MS[n]);
    };
    attempt(0);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [down, src]);

  if (down) {
    if (!fallbackSrc || backupDown) return fallback;
    // eslint-disable-next-line @next/next/no-img-element -- image de secours du site
    return <img {...rest} src={fallbackSrc} alt={alt} style={{ ...style, color: "transparent" }} onError={() => setBackupDown(true)} />;
  }
  // eslint-disable-next-line @next/next/no-img-element -- images déjà allégées par /api/photos et /api/logos
  return <img {...rest} ref={ref} src={src} alt={alt} style={{ ...style, color: "transparent" }} onError={() => setDown(true)} />;
}
