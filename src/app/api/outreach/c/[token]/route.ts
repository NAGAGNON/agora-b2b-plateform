import { NextResponse } from "next/server";
import { isUuid } from "@/lib/format";
import { createAdminClient } from "@/lib/supabase/admin";
import { notifyHotLead } from "@/lib/outreach/hot-lead";
import { AUTOMATED_VISIT_COOKIE, OUTREACH_COOKIE, OUTREACH_COOKIE_MAX_AGE, isAutomatedHit, recipientFromToken, track } from "@/lib/outreach/tracking";

/**
 * Lien suivi d'un e-mail de prospection. Destinations possibles UNIQUEMENT :
 * la sélection personnalisée, ou une opportunité faisant partie de la sélection
 * du destinataire (aucune redirection ouverte).
 *
 * Le clic pose le cookie du parcours (jeton signé) : tant que le visiteur n'est pas
 * connecté, le détail des offres lui est présenté derrière la page d'accès
 * « Créez votre compte pour accéder à cette offre » (contrôle côté serveur, sur la
 * fiche de l'offre et sur le lien vers sa source).
 */
export async function GET(req: Request, ctx: RouteContext<"/api/outreach/c/[token]">) {
  const { token } = await ctx.params;
  // Redirections sur l'origine de la requête (domaine de production ou de prévisualisation)
  const base = new URL(req.url).origin;
  const r = await recipientFromToken(token);
  if (!r) return NextResponse.redirect(`${base}/opportunites`, 302);
  const o = new URL(req.url).searchParams.get("o");
  const utm = "utm_source=linkprob2b-outreach&utm_medium=email";
  let target = `${base}/opportunites/selection/${token}?${utm}`;
  const sp = new URL(req.url).searchParams;
  // Offre « Visibilité » : lien vers la fiche de l'entreprise présentée (uniquement celle de la campagne)
  if (sp.get("p") === "1") {
    const { data: camp } = await createAdminClient().from("outreach_campaigns").select("kind, intro_template").eq("id", r.campaign_id).maybeSingle();
    let slug: string | null = null;
    try {
      slug = camp?.kind === "BOOST" ? ((JSON.parse(camp.intro_template ?? "{}") as { slug?: string }).slug ?? null) : null;
    } catch {
      slug = null;
    }
    if (slug && /^[a-z0-9-]+$/.test(slug)) {
      const dest = `${base}/entreprises/${slug}?${sp.get("m") === "1" ? "message=1&" : ""}utm_source=linkprob2b&utm_medium=email&utm_campaign=visibilite`;
      if (!isAutomatedHit(req, r.sent_at)) {
        await track(r, "CLICK", { meta: { to: sp.get("m") === "1" ? "message" : "fiche" } });
        await notifyHotLead(createAdminClient(), r);
      }
      const out = NextResponse.redirect(dest, { status: 302, headers: { "X-Robots-Tag": "noindex", "Cache-Control": "no-store" } });
      // Parcours mémorisé : la fiche s'affiche en entier et le message peut être envoyé sans compte
      out.cookies.set(OUTREACH_COOKIE, token, { httpOnly: true, secure: base.startsWith("https://"), sameSite: "lax", path: "/", maxAge: OUTREACH_COOKIE_MAX_AGE });
      return out;
    }
  }
  if (o && isUuid(o)) {
    const { data } = await createAdminClient().from("outreach_recipient_opportunities").select("opportunity_id").eq("recipient_id", r.id).eq("opportunity_id", o).maybeSingle();
    // « Envoyer un message » (e-mail dédié à un besoin) : la fiche s'ouvre sur le formulaire de message
    if (data) target = `${base}/opportunites/${o}?${new URL(req.url).searchParams.get("m") === "1" ? "message=1&" : ""}${utm}`;
  }
  // Vérification automatique par la messagerie : redirigée, mais pas comptée comme un clic
  const automated = isAutomatedHit(req, r.sent_at);
  if (!automated) await track(r, "CLICK", target.includes("/selection/") ? {} : { opportunityId: o! });
  const res = NextResponse.redirect(target, { status: 302, headers: { "X-Robots-Tag": "noindex", "Cache-Control": "no-store" } });
  // Pages affichées ensuite par ce navigateur de vérification : hors mesure d'audience (10 min)
  if (automated) res.cookies.set(AUTOMATED_VISIT_COOKIE, "1", { httpOnly: true, secure: base.startsWith("https://"), sameSite: "lax", path: "/", maxAge: 600 });
  res.cookies.set(OUTREACH_COOKIE, token, { httpOnly: true, secure: base.startsWith("https://"), sameSite: "lax", path: "/", maxAge: OUTREACH_COOKIE_MAX_AGE });
  return res;
}
