"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { CheckCircle2, Globe, Loader2, Mail, Phone, Search, Send } from "lucide-react";
import { contactWinnerForMe } from "@/app/actions/subcontracting";

const ghost =
  "inline-flex items-center justify-center gap-2 rounded-2xl bg-white px-3.5 py-2.5 text-sm font-semibold text-navy ring-1 ring-slate-200 transition duration-200 hover:-translate-y-0.5 hover:ring-teal/60 hover:shadow-md hover:shadow-teal/10 active:translate-y-0";

/** « Proposer mes services » à une entreprise titulaire : appeler, écrire, ou laisser LinkPro la contacter. */
export function WinnerContact({ prospectId, email, phone, website, mailto }: { prospectId: string | null; email: string | null; phone: string | null; website: string | null; mailto: string | null }) {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string; campaign?: boolean } | null>(null);
  const call = phone ? (
    <a href={`tel:${phone.replace(/\s/g, "")}`} className={ghost}>
      <Phone className="size-4 text-teal-600" aria-hidden /> Appeler
      <span className="font-medium text-slate-500">{phone}</span>
    </a>
  ) : null;
  if (!email || !prospectId) {
    return (
      <div className="mt-4 space-y-2" data-testid="winner-no-contact">
        {call}
        <p className="flex items-center gap-2 rounded-2xl bg-slate-50 px-3 py-2.5 text-xs text-slate-500">
          <Search className="size-3.5 shrink-0 animate-pulse text-teal-600" aria-hidden />
          <span>
            Adresse e-mail en cours de recherche
            {website ? (
              <>
                {" · "}
                <a href={website} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-semibold text-teal-700 hover:underline">
                  <Globe className="size-3" aria-hidden /> son site
                </a>
              </>
            ) : (
              " : revenez dans quelques jours."
            )}
          </span>
        </p>
      </div>
    );
  }
  if (msg?.ok) {
    return (
      <p role="status" className="mt-4 flex animate-pop items-center gap-2 rounded-2xl bg-teal-50 px-3.5 py-3 text-sm font-semibold text-teal-800 ring-1 ring-teal/30" data-testid="winner-contact">
        <CheckCircle2 className="size-5 shrink-0" aria-hidden /> {msg.text}
      </p>
    );
  }
  return (
    <div className="mt-4" data-testid="winner-contact">
      <div className="grid gap-2 sm:grid-cols-2">
        {call}
        <a href={mailto ?? `mailto:${email}`} className={ghost}>
          <Mail className="size-4 text-teal-600" aria-hidden /> Contacter par e-mail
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
          className="group inline-flex items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-navy to-petrol px-3.5 py-2.5 text-sm font-semibold text-white shadow-md shadow-navy/20 transition duration-200 hover:-translate-y-0.5 hover:shadow-lg hover:shadow-teal/20 active:translate-y-0 disabled:opacity-60 sm:col-span-2"
        >
          {pending ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Send className="size-4 text-teal-300 transition group-hover:translate-x-0.5" aria-hidden />}
          {pending ? "Envoi en cours…" : "Envoyer en passant par LinkPro"}
        </button>
      </div>
      <p className="mt-2 truncate text-xs text-slate-400">{email}</p>
      {msg && (
        <p role="status" className="mt-2 animate-pop rounded-2xl bg-slate-50 px-3 py-2 text-sm text-slate-700">
          {msg.text}{" "}
          {msg.campaign && <Link href="/dashboard/visibilite" className="font-semibold text-teal-700 underline">Lancer une campagne</Link>}
        </p>
      )}
    </div>
  );
}
