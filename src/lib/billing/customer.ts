import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { getStripe, stripeMode } from "@/lib/billing/stripe";

/** Garde-fou : refuse le mode LIVE tant qu'il n'a pas été explicitement autorisé (STRIPE_ALLOW_LIVE=1). */
export function liveBlocked() {
  return stripeMode() === "live" && process.env.STRIPE_ALLOW_LIVE !== "1";
}

/** Client Stripe de l'entreprise : réutilisé s'il existe, sinon créé (une seule fois, clé d'idempotence). */
export async function ensureCustomer(companyId: string, companyName: string, email: string): Promise<string> {
  const db = createAdminClient();
  const { data } = await db.from("companies").select("stripe_customer_id, siren").eq("id", companyId).single();
  if (data?.stripe_customer_id) return data.stripe_customer_id;
  const customer = await getStripe().customers.create(
    { name: companyName, email, metadata: { company_id: companyId }, preferred_locales: ["fr"], ...(data?.siren ? { invoice_settings: { custom_fields: [{ name: "SIREN client", value: data.siren }] } } : {}) },
    { idempotencyKey: `customer-${companyId}` },
  );
  await db.from("companies").update({ stripe_customer_id: customer.id }).eq("id", companyId).is("stripe_customer_id", null);
  const { data: again } = await db.from("companies").select("stripe_customer_id").eq("id", companyId).single();
  return again?.stripe_customer_id ?? customer.id;
}
