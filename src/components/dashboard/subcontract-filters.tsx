"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { Loader2, MapPin, Wrench } from "lucide-react";
import { SelectMenu } from "@/components/ui/select-menu";
import { DEPARTMENT_NAMES } from "@/lib/departments";

/** Filtres de la page Sous-traitance : la liste se met à jour dès qu'on change un choix. */
export function SubcontractFilters({ dep, sector, sectors }: { dep: string; sector: string | null; sectors: [string, string][] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const go = (next: { dep?: string; secteur?: string }) => {
    const q = new URLSearchParams({ dep: next.dep ?? dep });
    const s = next.secteur ?? sector ?? "";
    if (s) q.set("secteur", s);
    start(() => router.push(`/dashboard/sous-traitance?${q}`, { scroll: false }));
  };
  return (
    <div className="mb-6 grid gap-3 rounded-3xl bg-white/80 p-4 shadow-sm ring-1 ring-slate-200 backdrop-blur sm:grid-cols-[1fr_1fr_auto] sm:items-end" data-testid="subcontract-filters">
      <label className="block">
        <span className="mb-1.5 flex items-center gap-1.5 text-xs font-bold tracking-wide text-slate-500 uppercase">
          <MapPin className="size-3.5 text-teal-600" aria-hidden /> Département
        </span>
        <SelectMenu name="dep" value={dep} onChange={(e) => go({ dep: e.target.value })} aria-label="Département">
          {Object.entries(DEPARTMENT_NAMES).map(([code, name]) => (
            <option key={code} value={code}>{`${code} · ${name}`}</option>
          ))}
        </SelectMenu>
      </label>
      <label className="block">
        <span className="mb-1.5 flex items-center gap-1.5 text-xs font-bold tracking-wide text-slate-500 uppercase">
          <Wrench className="size-3.5 text-teal-600" aria-hidden /> Métier des marchés
        </span>
        <SelectMenu name="secteur" value={sector ?? ""} onChange={(e) => go({ secteur: e.target.value })} aria-label="Métier des marchés">
          <option value="">Travaux et bâtiment</option>
          {sectors.map(([slug, label]) => (
            <option key={slug} value={slug}>{label}</option>
          ))}
        </SelectMenu>
      </label>
      <p className="flex h-11 items-center gap-2 text-sm font-semibold text-slate-500" aria-live="polite">
        {pending ? (
          <>
            <Loader2 className="size-4 animate-spin text-teal-600" aria-hidden /> Recherche…
          </>
        ) : (
          <span className="text-xs font-medium text-slate-400">Mise à jour automatique</span>
        )}
      </p>
    </div>
  );
}
