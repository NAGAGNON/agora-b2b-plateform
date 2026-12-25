import { NextResponse, type NextRequest } from "next/server";
import type { EmailOtpType } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { bootstrapInitialAdmin } from "@/lib/email/auth-emails";
import { welcomeNewMember } from "@/lib/starter-alert";
import { planStep } from "@/lib/billing/plan-step";
import { safeInternalPath } from "@/lib/safe-path";
import { trackReferral } from "@/lib/outreach/tracking";

/** Retour des liens envoyés par e-mail (confirmation d'inscription, réinitialisation). */
export async function GET(request: NextRequest) {
  const { searchParams, origin } = request.nextUrl;
  const code = searchParams.get("code");
  const tokenHash = searchParams.get("token_hash");
  const type = searchParams.get("type") as EmailOtpType | null;
  const next = safeInternalPath(searchParams.get("suite"));
  const supabase = await createClient();

  let ok = false;
  if (code) ok = !(await supabase.auth.exchangeCodeForSession(code)).error;
  else if (tokenHash && type) ok = !(await supabase.auth.verifyOtp({ type, token_hash: tokenHash })).error;

  if (!ok) return NextResponse.redirect(new URL("/connexion?erreur=lien", origin));
  const { data } = await supabase.auth.getUser();
  if (data.user?.email) {
    await bootstrapInitialAdmin(data.user.email);
    // Premier passage par Google : compte créé à l'instant, e-mail de bienvenue comme pour une inscription classique
    const firstGoogleLogin = searchParams.get("fournisseur") === "google" && Date.now() - new Date(data.user.created_at).getTime() < 5 * 60_000;
    // Bouton Google : l'acceptation des CGU est affichée sous le bouton, elle est enregistrée à la création du compte
    if (firstGoogleLogin) await createAdminClient().from("users").update({ terms_accepted_at: new Date().toISOString() }).eq("id", data.user.id).is("terms_accepted_at", null);
    // Inscription par Google : comptée comme les inscriptions par formulaire dans la mesure d'audience
    if (firstGoogleLogin) await supabase.rpc("track_event", { p_event_name: "create_account" });
    if (type === "signup" || type === "email" || firstGoogleLogin) await welcomeNewMember({ id: data.user.id, email: data.user.email }, next, searchParams.get("ref"), searchParams.get("v"));
    if (searchParams.get("fournisseur") === "google" && searchParams.get("ref")) await trackReferral(searchParams.get("ref"), firstGoogleLogin ? "SIGNUP" : "LOGIN", data.user.id);
  }
  await supabase.rpc("accept_pending_invitations");
  // Nouvel inscrit sans page demandée : directement à la fiche entreprise (30 secondes), qui fait marcher
  // le site pour lui ; une page précise (offre, acheteur) reste prioritaire
  const isNew = type === "signup" || type === "email" || (searchParams.get("fournisseur") === "google" && Boolean(data.user) && Date.now() - new Date(data.user!.created_at).getTime() < 5 * 60_000);
  if (isNew && data.user && !next.startsWith("/onboarding")) {
    const { count } = await supabase.from("company_members").select("company_id", { count: "exact", head: true }).eq("user_id", data.user.id);
    // Page demandée (offre, acheteur) gardée en « suite » : ouverte juste après la fiche express, ou en la passant
    if (!count) return NextResponse.redirect(new URL(await planStep(`/onboarding/entreprise?${new URLSearchParams({ bienvenue: "1", ...(searchParams.get("suite") ? { suite: next } : {}) })}`), origin));
  }
  return NextResponse.redirect(new URL(isNew ? await planStep(next) : next, origin));
}
