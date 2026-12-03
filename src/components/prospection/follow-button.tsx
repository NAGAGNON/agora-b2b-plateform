"use client";

import { useState, useTransition } from "react";
import { Check, UserPlus } from "lucide-react";
import { addContact } from "@/app/actions/client-contacts";

/** Ajoute une entreprise contactée à « Mes contacts » pour suivre la suite (réponse, rendez-vous, client). */
export function FollowButton({ organization, city }: { organization: string; city: string | null }) {
  const [done, setDone] = useState<string | null>(null);
  const [pending, start] = useTransition();
  if (done) return <span className="inline-flex items-center gap-1 text-xs font-semibold text-teal-700"><Check className="size-3.5" aria-hidden /> {done}</span>;
  return (
    <button
      type="button"
      disabled={pending}
      onClick={() =>
        start(async () => {
          const r = await addContact({ organization, city: city ?? "", notes: "Contactée par ma campagne LinkPro B2B" }).catch(() => ({ ok: false as const, error: "Réessayez." }));
          setDone(r.ok ? "Dans mes contacts" : r.error);
        })
      }
      className="inline-flex items-center gap-1 rounded-lg bg-white px-2.5 py-1.5 text-xs font-bold text-navy ring-1 ring-slate-200 hover:ring-teal disabled:opacity-50"
    >
      <UserPlus className="size-3.5" aria-hidden /> Suivre
    </button>
  );
}
