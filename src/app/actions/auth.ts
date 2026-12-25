"use server";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { rateLimit } from "@/lib/rate-limit";
import { env } from "@/lib/env";
import { logServerError } from "@/lib/errors";
import { createAdminClient } from "@/lib/supabase/admin";
import { appSendsAuthEmails, bootstrapInitialAdmin, resendSignupConfirmation, sendPasswordReset } from "@/lib/email/auth-emails";
import { welcomeNewMember } from "@/lib/starter-alert";
import { planStep } from "@/lib/billing/plan-step";
import { safeInternalPath } from "@/lib/safe-path";
import { recipientFromReferral, referralStillTrusted, trackReferral, trackSignupReferral } from "@/lib/outreach/tracking";
import { newPasswordSchema, parseForm, resetRequestSchema, signInSchema, signUpSchema, type ActionResult } from "@/lib/validation";

// Uniquement des chemins internes (évite les redirections ouvertes).
const safeNext = (next: FormDataEntryValue | null, fallback = "/dashboard") => safeInternalPath(next, fallback);

export async function signIn(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  const parsed = parseForm(signInSchema, formData);
  if (!parsed.success) return parsed.result;
  if (!(await rateLimit("login", 10, 600))) {
    return { ok: false, error: "Trop de tentatives de connexion. Réessayez dans quelques minutes." };
  }
  const supabase = await createClient();
  const { data: signedIn, error } = await supabase.auth.signInWithPassword(parsed.data);
  if (error) {
    if (/confirm/i.test(error.message)) {
      return { ok: false, error: "Votre adresse e-mail n'est pas encore confirmée. Consultez le lien reçu par e-mail." };
    }
    return { ok: false, error: "Adresse e-mail ou mot de passe incorrect." };
  }
  await bootstrapInitialAdmin(parsed.data.email);
  await supabase.rpc("accept_pending_invitations");
  // Connexion depuis la page d'accès d'une offre (e-mail de prospection)
  await trackReferral(formData.get("ref"), "LOGIN", signedIn.user?.id ?? null);
  const next = safeNext(formData.get("suite"));
  const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
  if (aal && aal.nextLevel === "aal2" && aal.currentLevel !== "aal2") {
    redirect(`/connexion/verification?suite=${encodeURIComponent(next)}`);
  }
  redirect(next);
}

/** Identifiant de la visite pendant laquelle le formulaire d'inscription a été rempli. */
function visitId(formData: FormData): string | null {
  const v = formData.get("visite");
  return typeof v === "string" && /^[0-9a-f-]{36}$/i.test(v) ? v : null;
}

export async function signUp(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  const parsed = parseForm(signUpSchema, formData);
  if (!parsed.success) return parsed.result;
  if (!(await rateLimit("signup", 5, 3600))) {
    return { ok: false, error: "Trop d'inscriptions depuis cette connexion. Réessayez plus tard." };
  }
  const supabase = await createClient();
  const { data: reg } = await supabase.from("platform_settings").select("value").eq("key", "registrations").maybeSingle();
  if (reg && (reg.value as { open?: boolean }).open === false) {
    return { ok: false, error: "Les inscriptions sont temporairement fermées." };
  }
  const meta = {
    full_name: parsed.data.fullName,
    terms_accepted: "true",
    marketing_consent: parsed.data.marketing ? "true" : "false",
  };
  // Offre (ou page) à ouvrir après l'inscription : parcours « e-mail de prospection »
  const next = safeNext(formData.get("suite"), "/onboarding/entreprise");
  // Nouvel inscrit : d'abord la fiche express (métier et ville, 30 s) avec retour à la page demandée et un lien
  // « Passer cette étape » ; sans elle, le site ne trie rien pour lui (35 inscrits sur 66 sans fiche au 18/11).
  // Le parcours « e-mail de prospection » (cas 0 ci-dessous) garde l'ouverture directe de l'offre.
  const landing = /^\/(onboarding|dashboard|essai)/.test(next) ? next : `/onboarding/entreprise?${new URLSearchParams({ suite: next })}`;
  const exists = { ok: false as const, error: "Un compte existe déjà avec cette adresse. Connectez-vous ou réinitialisez votre mot de passe." };
  const weak = { ok: false as const, error: "Mot de passe trop faible.", fieldErrors: { password: "Mot de passe trop faible ou trop courant." } };
  const failed = { ok: false as const, error: "L'inscription n'a pas pu aboutir. Veuillez réessayer." };

  // 0. Parcours « e-mail de prospection » avec l'adresse qui a reçu l'e-mail : l'adresse est
  //    déjà prouvée (lien signé reçu dans cette boîte) → compte activé, connexion immédiate et
  //    ouverture directe de l'offre (lien de moins de 30 jours). Toute autre adresse, ou un lien
  //    plus ancien, passe par la confirmation habituelle.
  const recipient = await recipientFromReferral(formData.get("ref"));
  if (recipient?.email && recipient.email.toLowerCase() === parsed.data.email.toLowerCase() && referralStillTrusted(recipient)) {
    const { data: created, error } = await createAdminClient().auth.admin.createUser({
      email: parsed.data.email,
      password: parsed.data.password,
      email_confirm: true,
      user_metadata: meta,
    });
    if (error) {
      if (/already|registered|exists/i.test(error.message)) return exists;
      if (/password/i.test(error.message)) return weak;
      logServerError("signUp (prospection)", error);
      return failed;
    }
    const { error: signInError } = await supabase.auth.signInWithPassword({ email: parsed.data.email, password: parsed.data.password });
    if (signInError) return { ok: true, message: "Compte créé. Vous pouvez vous connecter." };
    await bootstrapInitialAdmin(parsed.data.email);
    await supabase.rpc("track_event", { p_event_name: "create_account" });
    await trackSignupReferral(formData.get("ref"), created.user?.id ?? null);
    if (created.user) await welcomeNewMember({ id: created.user.id, email: parsed.data.email }, next, formData.get("ref"), formData.get("visite"));
    redirect(await planStep(next));
  }

  // 1. Fournisseur e-mail configuré : compte activé tout de suite, sans attendre la confirmation de
  //    l'adresse (une partie des inscrits s'arrêtait là). Connexion immédiate, alerte de départ et
  //    e-mail de bienvenue (avec « ce n'est pas vous ? » pour une adresse utilisée par erreur).
  if (appSendsAuthEmails()) {
    const { data: created, error } = await createAdminClient().auth.admin.createUser({
      email: parsed.data.email,
      password: parsed.data.password,
      email_confirm: true,
      user_metadata: meta,
    });
    if (error) {
      if (/already|registered|exists/i.test(error.message)) return exists;
      if (/password/i.test(error.message)) return weak;
      logServerError("signUp", error);
      return failed;
    }
    const { error: signInError } = await supabase.auth.signInWithPassword({ email: parsed.data.email, password: parsed.data.password });
    if (signInError) return { ok: true, message: "Compte créé. Vous pouvez vous connecter." };
    await bootstrapInitialAdmin(parsed.data.email);
    await supabase.rpc("track_event", { p_event_name: "create_account" });
    await trackSignupReferral(formData.get("ref"), created.user?.id ?? null);
    if (created.user) await welcomeNewMember({ id: created.user.id, email: parsed.data.email }, next, formData.get("ref"), formData.get("visite"));
    redirect(await planStep(landing));
  }

  // 2. Prévisualisation / développement sans fournisseur e-mail : activation immédiate.
  if (!env.isProduction) {
    const { data: created, error } = await createAdminClient().auth.admin.createUser({
      email: parsed.data.email,
      password: parsed.data.password,
      email_confirm: true,
      user_metadata: meta,
    });
    if (error) {
      if (/already|registered|exists/i.test(error.message)) return exists;
      if (/password/i.test(error.message)) return weak;
      logServerError("signUp (staging)", error);
      return failed;
    }
    const { error: signInError } = await supabase.auth.signInWithPassword({ email: parsed.data.email, password: parsed.data.password });
    if (signInError) return { ok: true, message: "Compte créé. Vous pouvez vous connecter." };
    await bootstrapInitialAdmin(parsed.data.email);
    await supabase.rpc("track_event", { p_event_name: "create_account" });
    await trackSignupReferral(formData.get("ref"), created.user?.id ?? null);
    if (created.user) await welcomeNewMember({ id: created.user.id, email: parsed.data.email }, next, formData.get("ref"), formData.get("visite"));
    redirect(await planStep(landing));
  }

  // 3. Production sans Resend : service d'envoi configuré dans Supabase (SMTP du projet).
  const { data, error } = await supabase.auth.signUp({
    email: parsed.data.email,
    password: parsed.data.password,
    options: { emailRedirectTo: `${env.siteUrl}/auth/confirmation?${new URLSearchParams({ suite: next, ...(visitId(formData) ? { v: visitId(formData)! } : {}) })}`, data: meta },
  });
  if (error) {
    logServerError("signUp", error);
    if (/already|registered|exists/i.test(error.message)) return exists;
    if (/password/i.test(error.message)) return weak;
    return failed;
  }
  await supabase.rpc("track_event", { p_event_name: "create_account" });
  await trackSignupReferral(formData.get("ref"), data.user?.id ?? null);
  // Provenance enregistrée dès la création du compte (le lien de confirmation peut s'ouvrir sur un autre appareil)
  const visit = visitId(formData);
  if (data.user && visit) await createAdminClient().from("users").update({ signup_visit: visit }).eq("id", data.user.id).is("signup_visit", null).then(({ error: e }) => e && logServerError("signup visit", e));
  if (!data.session) {
    const message = next.startsWith("/opportunites/")
      ? "Compte créé. Cliquez sur le lien reçu par e-mail pour l'activer : vous serez connecté et l'offre s'ouvrira directement."
      : "Compte créé. Un e-mail de confirmation vient de vous être envoyé : cliquez sur le lien pour activer votre compte.";
    return { ok: true, message };
  }
  await bootstrapInitialAdmin(parsed.data.email);
  redirect(await planStep(landing));
}

export async function signOut() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/");
}

export async function requestPasswordReset(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  const parsed = parseForm(resetRequestSchema, formData);
  if (!parsed.success) return parsed.result;
  if (!(await rateLimit("reset", 5, 3600))) {
    return { ok: false, error: "Trop de demandes. Réessayez plus tard." };
  }
  if (appSendsAuthEmails()) {
    await sendPasswordReset(parsed.data.email);
  } else {
    const supabase = await createClient();
    await supabase.auth.resetPasswordForEmail(parsed.data.email, {
      redirectTo: `${env.siteUrl}/auth/confirmation?suite=/reinitialiser-mot-de-passe`,
    });
  }
  // Réponse identique que le compte existe ou non (pas d'énumération).
  return { ok: true, message: "Si un compte existe pour cette adresse, un e-mail de réinitialisation vient d'être envoyé. Cliquez sur le lien dans l'heure : une nouvelle demande remplace les liens précédents." };
}

export async function updatePassword(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  const parsed = parseForm(newPasswordSchema, formData);
  if (!parsed.success) return parsed.result;
  const supabase = await createClient();
  const { error } = await supabase.auth.updateUser({ password: parsed.data.password });
  if (error) return { ok: false, error: "Le mot de passe n'a pas pu être modifié. Le lien a peut-être expiré." };
  return { ok: true, message: "Votre mot de passe a été modifié." };
}

/** Nouvel e-mail d'activation (compte créé mais jamais confirmé). Réponse identique dans tous les cas. */
export async function resendConfirmation(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const parsed = parseForm(resetRequestSchema, fd);
  if (!parsed.success) return parsed.result;
  if (!(await rateLimit("resend-confirmation", 3, 3600))) return { ok: false, error: "Trop de demandes. Réessayez dans une heure." };
  if (appSendsAuthEmails()) await resendSignupConfirmation(parsed.data.email).catch((e) => logServerError("resend confirmation", e));
  return { ok: true, message: "Si un compte non activé existe pour cette adresse, un nouveau lien d'activation vient d'être envoyé. Pensez à vérifier vos courriers indésirables." };
}

/**
 * Inscription / connexion avec Google (Supabase Auth, fournisseur Google). Retour sur
 * /auth/confirmation, qui ouvre la session puis la page demandée (ou la création de la fiche).
 */
export async function signInWithGoogle(formData: FormData) {
  const next = safeNext(formData.get("suite"), "/onboarding/entreprise");
  // Provenance (e-mail de prospection) : jeton signé, vérifié au retour (inscription comptée pour la campagne)
  const rawRef = formData.get("ref");
  const ref = typeof rawRef === "string" && /^o\.[A-Za-z0-9_.-]{20,60}$/.test(rawRef) ? rawRef : null;
  const rawVisit = formData.get("visite");
  const visit = typeof rawVisit === "string" && /^[0-9a-f-]{36}$/i.test(rawVisit) ? rawVisit : null;
  const supabase = await createClient();
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: "google",
    options: { redirectTo: `${env.siteUrl}/auth/confirmation?${new URLSearchParams({ suite: next, fournisseur: "google", ...(ref ? { ref } : {}), ...(visit ? { v: visit } : {}) })}` },
  });
  if (error || !data.url) {
    logServerError("google oauth", error);
    redirect(`/inscription?${new URLSearchParams({ suite: next, erreur: "google" })}`);
  }
  redirect(data.url);
}
