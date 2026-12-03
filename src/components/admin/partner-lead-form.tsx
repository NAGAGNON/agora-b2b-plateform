"use client";

import { useActionState } from "react";
import { updatePartnerLead } from "@/app/actions/partners";
import { LEAD_STATUS } from "@/lib/partners";
import type { ActionResult } from "@/lib/validation";

export function PartnerLeadForm({ id, status, amount, note }: { id: string; status: string; amount: number | null; note: string | null }) {
  const [state, action, pending] = useActionState((p: ActionResult | null, fd: FormData) => updatePartnerLead(p, fd), null);
  return (
    <form action={action} className="flex flex-wrap items-center gap-2" data-testid="partner-lead-form">
      <input type="hidden" name="id" value={id} />
      <select name="status" defaultValue={status} className="h-9 rounded-lg border border-slate-300 px-2 text-sm">
        {Object.entries(LEAD_STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
      </select>
      <input name="amount" defaultValue={amount ?? ""} placeholder="Montant signé (€)" inputMode="decimal" className="h-9 w-36 rounded-lg border border-slate-300 px-2 text-sm" />
      <input name="note" defaultValue={note ?? ""} placeholder="Note" className="h-9 min-w-40 flex-1 rounded-lg border border-slate-300 px-2 text-sm" />
      <button disabled={pending} className="h-9 rounded-lg bg-navy px-3 text-sm font-bold text-white disabled:opacity-60">{pending ? "…" : "Enregistrer"}</button>
      {state?.ok && <span className="text-xs text-teal-700">Enregistré</span>}
      {state && !state.ok && <span className="text-xs text-red-600">{state.error}</span>}
    </form>
  );
}
