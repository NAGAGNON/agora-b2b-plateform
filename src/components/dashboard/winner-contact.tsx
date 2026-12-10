"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { Mail, Send } from "lucide-react";
import { contactWinnerForMe } from "@/app/actions/subcontracting";

/** « Proposer mes services » à une entreprise titulaire : écrire soi-même, ou laisser LinkPro la contacter. */
export function WinnerContact({ prospectId, email, website, mailto }: { prospectId: string | null; email: string | null; website: string | null; mailto: string | null }) {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string; campaign?: boolean } | null>(null);
  if (!email || !prospectId) {
    return (
      <p className="mt-3 text-xs text-slate-500" data-testid="winner-no-contact">
        {website ? (
          <>
            Adresse e-mail en cours de recherche ·{" "}
            <a href={website} target="_blank" rel="noopener noreferrer" className="font-semibold text-teal-700 underline">site de l&apos;entreprise</a>
          </>
        ) : (
          "Coordonnées en cours de recherche : revenez dans quelques jours."
        )}
      </p>
    );
  }
  return (
    <div className="mt-3" data-testid="winner-contact">
      <div className="flex flex-wrap gap-2">
        <a href={mailto ?? `mailto:${email}`} className="inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-sm font-semibold text-navy ring-1 ring-slate-300 hover:bg-slate-50">
          <Mail className="size-4" aria-hidden /> Écrire moi-même
        </a>
        <button
          type="button"
          disabled={pending}
          onClick={() =>
            start(async () => {
              const r = await contactWinnerForMe(prospectId);
              if (!r.ok) setMsg({ ok: false, text: r.error });
              else if (r.data?.needCampaign) setMsg({ ok: false, text: "Il faut une campagne de visibilité active pour que LinkPro écrive à votre place.", campaign: true });
              else setMsg({ ok: true, text: r.message ?? "C'est noté." });
            })
          }
          className="inline-flex items-center gap-1.5 rounded-xl bg-navy px-3 py-2 text-sm font-semibold text-white disabled:opacity-60"
        >
          <Send className="size-4" aria-hidden /> {pending ? "Envoi…" : "LinkPro la contacte pour moi"}
        </button>
      </div>
      <p className="mt-1 break-all text-xs text-slate-500">{email}</p>
      {msg && (
        <p role="status" className={`mt-2 text-sm ${msg.ok ? "text-teal-700" : "text-slate-700"}`}>
          {msg.text}{" "}
          {msg.campaign && <Link href="/dashboard/visibilite" className="font-semibold text-teal-700 underline">Lancer une campagne</Link>}
        </p>
      )}
    </div>
  );
}
