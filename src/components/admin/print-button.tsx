"use client";

import { Download } from "lucide-react";

/** Télécharger la page en PDF : impression du navigateur (« Enregistrer au format PDF »). */
export function PrintButton() {
  return (
    <button
      type="button"
      onClick={() => window.print()}
      className="inline-flex items-center gap-2 rounded-xl bg-navy px-4 py-2.5 text-sm font-semibold text-white transition hover:-translate-y-0.5 print:hidden"
    >
      <Download className="size-4" aria-hidden /> Télécharger en PDF
    </button>
  );
}
