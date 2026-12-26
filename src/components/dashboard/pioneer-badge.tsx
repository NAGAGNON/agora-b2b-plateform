import { Award } from "lucide-react";
import { createClient } from "@/lib/supabase/server";

/** Membre pionnier : simple remerciement. Plus aucune date : le Pro offert s'arrête au lancement payant (décision du 26/12/2026). */
export async function PioneerBadge({ userId, now }: { userId: string; now: number }) {
  const { data } = await (await createClient()).from("pioneer_rewards").select("pro_until").eq("user_id", userId).maybeSingle();
  if (!data || new Date(data.pro_until).getTime() < now) return null;
  return (
    <p className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-2xl bg-gradient-to-r from-teal-50 to-sky px-4 py-3 text-sm text-navy ring-1 ring-teal/30">
      <Award className="size-4 shrink-0 text-teal-700" aria-hidden />
      <span className="flex-1">
        <strong>Membre pionnier</strong> : vous étiez parmi les tout premiers sur LinkProB2B. Merci pour votre fidélité !
      </span>
    </p>
  );
}
