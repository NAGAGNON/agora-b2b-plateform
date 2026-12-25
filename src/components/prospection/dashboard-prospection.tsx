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
    <Link href="/dashboard/prospection" className="group flex items-center gap-4 rounded-2xl bg-gradient-to-r from-navy to-violet-900 p-4 text-white shadow-md transition hover:shadow-xl" data-testid="prospection-access">
      <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-teal text-navy">
        <BarChart3 className="size-5" aria-hidden />
      </span>
      <span className="flex-1 text-sm">
        <strong className="block text-base">Suivez votre prospection</strong>
        <span className="text-slate-300">Qui a reçu votre présentation, qui a ouvert votre fiche, qui vous a écrit : tout est dans « Prospection &amp; visibilité ».</span>
      </span>
      <ArrowRight className="size-5 shrink-0 text-teal transition-transform group-hover:translate-x-1" aria-hidden />
    </Link>
  );
}
