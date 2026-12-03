"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";

/**
 * Espace membre : en changeant de page, on repart toujours du haut. Sans cela, Next.js garde la position
 * quand la page reste visible, ou descend jusqu'au contenu quand elle ne l'est pas : la page semblait
 * « monter et descendre » au hasard à chaque clic. Un simple changement de filtre (?jour=…) ne bouge rien.
 */
export function DashboardScrollReset() {
  const pathname = usePathname();
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    window.scrollTo({ top: 0, left: 0, behavior: "instant" as ScrollBehavior });
  }, [pathname]);
  return null;
}
