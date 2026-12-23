"use server";

import { revalidatePath } from "next/cache";
import { requireCompany } from "@/lib/auth";
import { claimChristmasGift } from "@/lib/gifts";
import { rateLimit } from "@/lib/rate-limit";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

export type GiftResult = { ok: true; mode: "NEW" | "EXTEND"; until: string } | { ok: false; error: string };

export async function openChristmasGift(): Promise<GiftResult> {
  const session = await requireCompany("/cadeau");
  if (session.activeCompany.role !== "COMPANY_ADMIN") return { ok: false, error: "Seul un administrateur de votre entreprise peut activer ce cadeau." };
  if (!(await rateLimit("gift", 10, 3600))) return { ok: false, error: "Trop d'essais. Réessayez dans quelques minutes." };
  const r = await claimChristmasGift(createAdminClient(), await createClient(), { companyId: session.activeCompany.company.id, userId: session.userId });
  if (r.ok) {
    revalidatePath("/dashboard");
    revalidatePath("/dashboard/visibilite");
  }
  return r;
}
