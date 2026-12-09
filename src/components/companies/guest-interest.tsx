"use client";

import { useState, useTransition } from "react";
import { Handshake, Clock } from "lucide-react";
import { expressInterestAsGuest } from "@/app/actions/company-contact";

/** Intérêt en un clic (visiteur arrivé par l'e-mail de présentation) : mise en relation, ou « plus tard ». */
export function GuestInterest({ companyId, companyName }: { companyId: string; companyName: string }) {
  const [consent, setConsent] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const send = (kind: "now" | "later") =>
    start(async () => {
      const r = await expressInterestAsGuest(companyId, kind, consent);
      setMsg({ ok: r.ok, text: r.ok ? (r.message ?? "C'est noté.") : (r.error ?? "Une erreur est survenue.") });
    });

  if (msg?.ok) return <p data-testid="guest-interest-done" className="w-full rounded-xl bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-800">{msg.text}</p>;
  return (
    <div className="w-full rounded-2xl border border-slate-200 bg-white p-4" data-testid="guest-interest">
      <p className="text-sm font-bold text-navy">Les prestations de {companyName} vous intéressent ?</p>
      <label className="mt-3 flex items-start gap-2 text-sm text-slate-600">
        <input type="checkbox" className="mt-0.5 h-4 w-4" checked={consent} onChange={(e) => setConsent(e.target.checked)} data-testid="guest-interest-consent" />
        <span>J&apos;accepte que mon adresse e-mail et le nom de mon entreprise soient transmis à {companyName} pour être recontacté.</span>
      </label>
      <div className="mt-3 flex flex-col gap-2 sm:flex-row">
        <button type="button" disabled={pending} onClick={() => send("now")} data-testid="guest-interest-now"
          className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-navy px-5 text-sm font-bold text-white hover:bg-navy-900 disabled:opacity-60">
          <Handshake className="h-4 w-4" aria-hidden /> Je souhaite être mis en relation
        </button>
        <button type="button" disabled={pending} onClick={() => send("later")} data-testid="guest-interest-later"
          className="inline-flex h-11 items-center justify-center gap-2 rounded-xl border border-slate-300 px-5 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60">
          <Clock className="h-4 w-4" aria-hidden /> Cela pourrait m&apos;intéresser plus tard
        </button>
      </div>
      {msg && !msg.ok && <p className="mt-2 text-sm text-red-700">{msg.text}</p>}
    </div>
  );
}
