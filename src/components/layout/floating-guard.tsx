"use client";

import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { keyboardOpen, staleShift, type ViewportMeasure } from "@/lib/viewport-shift";

const EDITABLE = 'input:not([type="checkbox"]):not([type="radio"]):not([type="button"]):not([type="submit"]), textarea, select, [contenteditable="true"]';

function measure(vv: VisualViewport): ViewportMeasure {
  return {
    innerHeight: window.innerHeight,
    height: vv.height,
    offsetTop: vv.offsetTop,
    scale: vv.scale,
    editing: Boolean(document.activeElement?.matches(EDITABLE)),
  };
}

/**
 * Garde les boutons flottants (classe « floating ») à leur place sur téléphone : cachés pendant la saisie au clavier,
 * puis remis tout en bas quand il se ferme, même si Safari a conservé l'ancienne hauteur d'écran.
 */
export function FloatingGuard() {
  const pathname = usePathname();

  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv || !window.matchMedia("(pointer: coarse)").matches) return;
    const root = document.documentElement;
    let frame = 0;
    const timers = new Set<ReturnType<typeof setTimeout>>();

    const apply = () => {
      frame = 0;
      const m = measure(vv);
      root.toggleAttribute("data-keyboard", keyboardOpen(m));
      const shift = staleShift(m);
      if (shift) root.style.setProperty("--floating-shift", `${shift}px`);
      else root.style.removeProperty("--floating-shift");
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(apply);
    };
    // Clavier fermé : un défilement d'un pixel, aussitôt annulé, oblige Safari à recalculer la position des éléments fixes
    const settle = () => {
      for (const delay of [80, 350, 800]) {
        const t = setTimeout(() => {
          timers.delete(t);
          if (staleShift(measure(vv))) {
            const y = window.scrollY;
            window.scrollTo({ top: y > 0 ? y - 1 : 1, behavior: "instant" });
            window.scrollTo({ top: y, behavior: "instant" });
          }
          schedule();
        }, delay);
        timers.add(t);
      }
    };

    settle();
    vv.addEventListener("resize", schedule);
    vv.addEventListener("scroll", schedule);
    window.addEventListener("scroll", schedule, { passive: true });
    document.addEventListener("focusin", schedule);
    document.addEventListener("focusout", settle);
    return () => {
      cancelAnimationFrame(frame);
      timers.forEach(clearTimeout);
      vv.removeEventListener("resize", schedule);
      vv.removeEventListener("scroll", schedule);
      window.removeEventListener("scroll", schedule);
      document.removeEventListener("focusin", schedule);
      document.removeEventListener("focusout", settle);
    };
  }, [pathname]);

  return null;
}
