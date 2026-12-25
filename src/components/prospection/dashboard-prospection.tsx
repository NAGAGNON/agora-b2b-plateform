import Link from "next/link";
import { ArrowRight, BarChart3 } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { freeLaunch } from "@/lib/billing/entitlements";
import { ProspectionShowcase } from "@/components/prospection/prospection-showcase";

/**
 * Tableau de bord : présentation complète de « Prospection & visibilité » tant que l'entreprise n'a lancé
 * aucune campagne, puis un simple accès à son suivi.
 */
export async function DashboardProspection({ companyId }: { companyId: string }) {
  const supabase = await createClient();
  const [{ count }, free] = await Promise.all([
    supabase.from("visibility_boosts").select("id", { count: "exact", head: true }).eq("company_id", companyId).is("opportunity_id", null),
    freeLaunch().catch(() => false),
  ]);
  if (!count) return <ProspectionShowcase variant="dashboard" free={free} href="/dashboard/visibilite" cta="Lancer ma première campagne" />;
  return (
    <Link href="/dashboard/prospection" className="group flex items-center gap-4 rounded-[1.5rem] bg-white p-5 ring-1 ring-slate-200 transition-colors hover:bg-teal-50/60" data-testid="prospection-access">
      <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-pine text-white">
        <BarChart3 className="size-5" aria-hidden />
      </span>
      <span className="flex-1 text-sm">
        <strong className="block text-lg text-navy">Suivez votre prospection</strong>
        <span className="text-slate-600">Qui a reçu votre présentation, qui a ouvert votre fiche, qui vous a écrit : tout est dans « Prospection &amp; visibilité ».</span>
      </span>
      <ArrowRight className="size-5 shrink-0 text-teal-700 transition-transform group-hover:translate-x-1" aria-hidden />
    </Link>
  );
}
