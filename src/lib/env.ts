import "server-only";
import { siteUrl } from "@/lib/seo";

function pick(...names: string[]): string | undefined {
  for (const n of names) {
    const v = process.env[n];
    if (v && v.trim() !== "") return v.trim();
  }
  return undefined;
}

function required(value: string | undefined, label: string): string {
  if (!value) {
    throw new Error(`Variable d'environnement manquante : ${label}. Voir .env.example.`);
  }
  return value;
}

/**
 * Configuration serveur. Aucune clé Supabase n'est exposée au navigateur :
 * toutes les requêtes passent par le serveur Next.js (Server Components,
 * Server Actions, Route Handlers).
 */
export type AppEnv = "development" | "staging" | "production";

export const env = {
  /** Configuration publique du temps réel (URL et clé publique, protégées par RLS). */
  get realtime() {
    return { url: env.supabaseUrl, key: env.supabasePublishableKey };
  },
  get supabaseUrl() {
    return required(pick("SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_URL"), "SUPABASE_URL");
  },
  /** URL utilisée par le serveur (réseau interne si disponible, sinon l'URL publique). */
  get supabaseServerUrl() {
    return pick("SUPABASE_INTERNAL_URL") ?? env.supabaseUrl;
  },
  get supabasePublishableKey() {
    return required(
      pick("SUPABASE_PUBLISHABLE_KEY", "SUPABASE_ANON_KEY", "NEXT_PUBLIC_SUPABASE_ANON_KEY"),
      "SUPABASE_PUBLISHABLE_KEY",
    );
  },
  get supabaseSecretKey() {
    return required(pick("SUPABASE_SECRET_KEY", "SUPABASE_SERVICE_ROLE_KEY"), "SUPABASE_SECRET_KEY");
  },
  get siteUrl() {
    return siteUrl();
  },
  /**
   * Environnement applicatif : development (poste local), staging (prévisualisation,
   * données de démonstration autorisées) ou production (données réelles uniquement).
   * APP_ENV prime ; à défaut, déduit de VERCEL_ENV.
   */
  get appEnv(): AppEnv {
    const v = pick("APP_ENV");
    if (v === "production" || v === "staging" || v === "development") return v;
    if (process.env.VERCEL_ENV === "production") return "production";
    if (process.env.VERCEL_ENV === "preview") return "staging";
    return "development";
  },
  get isProduction() {
    return env.appEnv === "production";
  },
  /** Adresse du premier super-administrateur (promu automatiquement à sa première connexion). */
  get initialAdminEmail() {
    return pick("INITIAL_ADMIN_EMAIL")?.toLowerCase();
  },
  get cronSecret() {
    // Sur Vercel, CRON_SECRET est fourni à la tâche planifiée ; sans lui, /api/cron est fermé.
    return pick("CRON_SECRET");
  },
  get resendApiKey() {
    return pick("RESEND_API_KEY");
  },
  /**
   * Boîte d'e-mails de test (Mailpit, fournie par Supabase local) : hors production
   * uniquement. Les e-mails y sont réellement envoyés et consultables, sans sortir.
   */
  get mailpitUrl() {
    const v = pick("MAILPIT_URL");
    return v && !env.isProduction ? v.replace(/\/$/, "") : undefined;
  },
  /**
   * Transport d'e-mail actif, par ordre de priorité : smtp (serveur SMTP du domaine, sans coût
   * par e-mail), resend (API, si encore configurée), mailpit (boîte de test) ou aucun.
   */
  get emailTransport(): "smtp" | "resend" | "mailpit" | null {
    const smtp = Boolean(pick("SMTP_HOST") && pick("SMTP_USER") && pick("SMTP_PASSWORD"));
    // EMAIL_TRANSPORT=resend : tout part par Resend (adresse du domaine), sans secours SMTP
    if (pick("EMAIL_TRANSPORT") === "resend" && env.resendApiKey) return "resend";
    return smtp ? "smtp" : env.resendApiKey ? "resend" : env.mailpitUrl ? "mailpit" : null;
  },
  /** SMTP utilisable (jamais quand Resend est imposé). */
  get smtpConfigured() {
    // EMAIL_TRANSPORT=resend : plus aucun envoi par la boîte personnelle (pas de secours SMTP)
    if (pick("EMAIL_TRANSPORT") === "resend" && env.resendApiKey) return false;
    return Boolean(pick("SMTP_HOST") && pick("SMTP_USER") && pick("SMTP_PASSWORD"));
  },
  /** Expéditeur des envois Resend : toujours une adresse du domaine vérifié (jamais la boîte Gmail). */
  get resendFrom() {
    const explicit = pick("RESEND_FROM");
    if (explicit) return explicit;
    const from = env.emailFrom;
    return /@linkprob2b\.com>?$/i.test(from) ? from : "LinkProB2B <notifications@linkprob2b.com>";
  },
  /** Adresse de réponse des envois Resend : la boîte suivie (SMTP_USER ou EMAIL_REPLY_TO). */
  get emailReplyTo() {
    const v = pick("EMAIL_REPLY_TO") ?? pick("SMTP_USER");
    return v?.includes("@") ? v : undefined;
  },
  get emailFrom() {
    // À défaut d'EMAIL_FROM : la boîte SMTP elle-même (Gmail, Infomaniak… n'acceptent que leur
    // propre adresse comme expéditeur), sinon le domaine du site (sans « www. »), sinon linkprob2b.com.
    const explicit = pick("EMAIL_FROM");
    if (explicit) return explicit;
    const smtpUser = pick("SMTP_HOST") && pick("SMTP_PASSWORD") ? pick("SMTP_USER") : undefined;
    if (smtpUser?.includes("@")) return `LinkProB2B <${smtpUser}>`;
    const host = new URL(siteUrl()).hostname.replace(/^www\./, "");
    const domain = /(^localhost$|^127\.|\.vercel\.app$|\.trycloudflare\.com$)/.test(host) ? "linkprob2b.com" : host;
    return `LinkProB2B <notifications@${domain}>`;
  },
  get rateLimitSalt() {
    // À défaut de sel dédié, dérivé de la clé secrète (jamais exposée) pour rester imprévisible.
    return pick("RATE_LIMIT_SALT") ?? pick("SUPABASE_SECRET_KEY", "SUPABASE_SERVICE_ROLE_KEY")?.slice(-24) ?? "linkprob2b-dev-salt";
  },
};
