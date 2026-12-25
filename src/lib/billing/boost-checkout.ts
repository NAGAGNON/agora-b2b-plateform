import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { env } from "@/lib/env";
import { logServerError } from "@/lib/errors";
import { ensureCustomer, liveBlocked } from "@/lib/billing/customer";
import { getStripe, paidPlansOpen, taxRateId } from "@/lib/billing/stripe";

/** Sous ce prix, rien à payer en ligne (minimum accepté par Stripe : 0,50 €). */
export const MIN_ONLINE_PRICE = 0.5;

/** Paiement des campagnes ouvert ? Suit les mêmes garde-fous que les abonnements. */
export const boostPaymentOpen = (isStaff: boolean) => paidPlansOpen(isStaff) && !liveBlocked();

/** Ce qui est écrit sur la page de paiement et sur la facture. */
export function boostLabel(b: { target: string; daily_presentations: number; duration_days: number; featured_days: number }): string {
  if (!b.daily_presentations) return `Mise en avant « À la une » pendant ${b.featured_days} jours`;
  const what = b.target === "NEED" ? "Campagne pour votre besoin" : "Campagne de visibilité";
  return `${what}, ${b.daily_presentations} entreprises par jour pendant ${b.duration_days} jours`;
}

type Payer = { companyId: string; companyName: string; email: string; userId: string };
export type BoostCheckout = { url: string } | { started: true } | { error: string };

/**
 * Page de paiement Stripe d'une campagne en attente. Le montant vient de la base (calculé par
 * `request_visibility_boost`), jamais du navigateur. Une page encore ouverte est réutilisée :
 * on ne peut pas payer deux fois la même campagne.
 */
export async function boostCheckout(boostId: string, payer: Payer): Promise<BoostCheckout> {
  const db = createAdminClient();
  const { data: b } = await db
    .from("visibility_boosts")
    .select("id, target, daily_presentations, duration_days, featured_days, price_ht, status, stripe_session_id")
    .eq("id", boostId)
    .eq("company_id", payer.companyId)
    .maybeSingle();
  if (!b || b.status !== "PENDING") return { error: "Cette campagne n'attend pas de paiement." };
  if (Number(b.price_ht) < MIN_ONLINE_PRICE) {
    const { error } = await db.rpc("start_paid_boost", { p_id: b.id, p_paid: false });
    if (!error) return { started: true };
    logServerError("campagne incluse", error);
    return { error: "La campagne n'a pas pu démarrer. Réessayez dans quelques instants." };
  }
  try {
    const stripe = getStripe();
    if (b.stripe_session_id) {
      const open = await stripe.checkout.sessions.retrieve(b.stripe_session_id);
      if (open.status === "open" && open.url) return { url: open.url };
      if (open.status === "complete") return { error: "Votre paiement est en cours de confirmation. La campagne démarre dès qu'il est validé." };
    }
    const customer = await ensureCustomer(payer.companyId, payer.companyName, payer.email);
    const tax = taxRateId();
    const label = boostLabel(b);
    const metadata = { boost_id: b.id, company_id: payer.companyId };
    const cs = await stripe.checkout.sessions.create(
      {
        mode: "payment",
        customer,
        client_reference_id: payer.companyId,
        line_items: [{ quantity: 1, price_data: { currency: "eur", unit_amount: Math.round(Number(b.price_ht) * 100), product_data: { name: label } }, ...(tax ? { tax_rates: [tax] } : {}) }],
        invoice_creation: { enabled: true, invoice_data: { description: label, metadata } },
        payment_intent_data: { description: label, metadata },
        metadata: { ...metadata, paid_by: payer.userId },
        billing_address_collection: "required",
        customer_update: { address: "auto", name: "auto" },
        tax_id_collection: { enabled: true },
        locale: "fr",
        success_url: `${env.siteUrl}/dashboard/visibilite?paiement=succes&session_id={CHECKOUT_SESSION_ID}`,
        cancel_url: `${env.siteUrl}/dashboard/visibilite?paiement=annule`,
      },
      { idempotencyKey: `campagne-${b.id}-${b.stripe_session_id ?? "1"}` },
    );
    if (!cs.url) return { error: "Impossible d'ouvrir la page de paiement pour le moment." };
    await db.from("visibility_boosts").update({ stripe_session_id: cs.id }).eq("id", b.id);
    return { url: cs.url };
  } catch (e) {
    logServerError("stripe campagne", e);
    return { error: "Impossible d'ouvrir la page de paiement pour le moment. Réessayez dans quelques instants." };
  }
}

/** Campagne annulée : sa page de paiement encore ouverte est fermée, pour qu'elle ne puisse plus être réglée. */
export async function closeBoostCheckout(boostId: string) {
  try {
    const { data } = await createAdminClient().from("visibility_boosts").select("stripe_session_id").eq("id", boostId).maybeSingle();
    if (data?.stripe_session_id) await getStripe().checkout.sessions.expire(data.stripe_session_id);
  } catch (e) {
    logServerError("stripe campagne annulée", e);
  }
}
