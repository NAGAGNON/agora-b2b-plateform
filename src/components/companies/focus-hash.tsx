"use client";

import { useEffect, useState } from "react";

/** Arrivée depuis une candidature (#f-champ) : on amène la personne sur le champ exact, mis en évidence, avec un retour. */
export function FocusHash() {
  const [back, setBack] = useState(false);
  useEffect(() => {
    const h = window.location.hash.slice(1);
    if (!h.startsWith("f-")) return;
    const el = document.getElementById(h);
    if (!el) return;
    const fromApplication = document.referrer.includes("/dashboard/candidatures/");
    setTimeout(() => {
      setBack(fromApplication);
      el.scrollIntoView({ block: "center" });
      (el as HTMLInputElement).focus?.({ preventScroll: true });
      el.classList.add("ring-4", "ring-teal/50");
      setTimeout(() => el.classList.remove("ring-4", "ring-teal/50"), 4000);
    }, 200);
  }, []);
  if (!back) return null;
  return (
    <button type="button" onClick={() => history.back()} className="fixed bottom-4 left-4 z-40 rounded-xl bg-navy px-4 py-2.5 text-sm font-semibold text-white shadow-lg" data-testid="back-to-application">
      ← Enregistrez, puis revenez à ma candidature
    </button>
  );
}
