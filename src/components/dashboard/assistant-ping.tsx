"use client";

import { useEffect } from "react";
import { assistantPing } from "@/app/actions/support-assistant";

/** Signale au serveur que la personne est en train d'utiliser son espace (au plus toutes les 10 minutes). */
export function AssistantPing() {
  useEffect(() => {
    const run = () => {
      try {
        const last = Number(localStorage.getItem("lp-assistant-ping") ?? 0);
        if (Date.now() - last < 10 * 60_000) return;
        localStorage.setItem("lp-assistant-ping", String(Date.now()));
      } catch {
        /* stockage indisponible : on tente quand même, le serveur limite tout */
      }
      void assistantPing().catch(() => {});
    };
    const t = setTimeout(run, 20_000); // après 20 s sur la page : la personne est vraiment là
    return () => clearTimeout(t);
  }, []);
  return null;
}
