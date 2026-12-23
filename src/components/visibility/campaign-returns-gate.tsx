import { cache } from "react";
import { getSession } from "@/lib/auth";
import { openReturns } from "@/lib/campaign-returns";
import { logServerError } from "@/lib/errors";
import { createAdminClient } from "@/lib/supabase/admin";
import { CampaignReturnsPrompt, CampaignReturnsTodo } from "@/components/visibility/campaign-returns";

/** Retours à traiter de l'entreprise connectée (une seule lecture par page, partagée par la fenêtre et l'encart). */
const load = cache(async () => {
  const session = await getSession();
  const company = session?.activeCompany?.company;
  if (!session || !company) return null;
  const items = await openReturns(createAdminClient(), company.id).catch((e) => (logServerError("campaign returns", e), []));
  return items.length ? { items, me: { company: company.name, person: session.profile.full_name } } : null;
});

export async function CampaignReturnsGate() {
  const r = await load();
  return r ? <CampaignReturnsPrompt {...r} /> : null;
}

export async function CampaignReturnsCard() {
  const r = await load();
  return r ? <CampaignReturnsTodo {...r} /> : null;
}
