"use client";

import { useState, useTransition } from "react";
import { CalendarCheck } from "lucide-react";
import { markMeeting } from "@/app/actions/linkedin";

/** « Rendez-vous obtenu » : arrête la séquence pour cette entreprise et compte le résultat de la campagne. */
export function MeetingButton({ boostId, email, done = false }: { boostId: string; email: string; done?: boolean }) {
  const [pending, start] = useTransition();
  const [ok, setOk] = useState(done);
  const [error, setError] = useState<string | null>(null);
  if (ok)
    return (
      <span className="inline-flex items-center gap-1.5 rounded-xl bg-teal-50 px-3 py-2 text-sm font-semibold text-teal-800">
        <CalendarCheck className="size-4" aria-hidden /> Rendez-vous obtenu
      </span>
    );
  return (
    <>
      <button
        type="button"
        disabled={pending}
        onClick={() =>
          start(async () => {
            setError(null);
            const res = await markMeeting(boostId, email);
            if (res.ok) setOk(true);
            else setError(res.error);
          })
        }
        className="inline-flex items-center gap-1.5 rounded-xl bg-white px-3 py-2 text-sm font-semibold text-teal-700 ring-1 ring-teal-600 hover:bg-teal-50 disabled:opacity-50"
      >
        <CalendarCheck className="size-4" aria-hidden /> Rendez-vous obtenu
      </button>
      {error && <span className="text-xs text-rose-700">{error}</span>}
    </>
  );
}
