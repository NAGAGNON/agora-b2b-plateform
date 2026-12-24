import type { NextConfig } from "next";

const isDev = process.env.NODE_ENV !== "production";

// Le navigateur envoie les fichiers directement au stockage Supabase (URL signées).
const supabaseOrigin = (() => {
  try {
    return new URL(process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").origin;
  } catch {
    return "";
  }
})();

// Origine du site public : logo des e-mails affiché dans l'aperçu Outreach (sous-domaine).
const siteOrigin = (() => {
  try {
    return new URL(process.env.SITE_URL ?? process.env.NEXT_PUBLIC_SITE_URL ?? "").origin;
  } catch {
    return "";
  }
})();

const supabaseWs = supabaseOrigin ? supabaseOrigin.replace(/^http/, "ws") : "";

// Les données passent par le serveur ; le navigateur ne parle directement à Supabase
// que pour l'envoi de fichiers (URL signées) et le temps réel (WebSocket, RLS).
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  `img-src 'self' data: blob:${siteOrigin ? ` ${siteOrigin}` : ""}`,
  "font-src 'self' data:",
  `connect-src 'self' ${supabaseOrigin} ${supabaseWs}${isDev ? " ws: wss:" : ""}`.replace(/\s+/g, " ").trim(),
  "frame-ancestors 'none'",
  // Redirections vers Stripe Checkout et le portail client Stripe après validation du formulaire
  "form-action 'self' https://checkout.stripe.com https://billing.stripe.com",
  "base-uri 'self'",
  "object-src 'none'",
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: csp },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  experimental: {
    // Les fichiers ne transitent plus par les Server Actions (logo : 2 Mo max).
    serverActions: { bodySizeLimit: "4mb" },
  },
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders },
      // Plan du site (3,8 Mo, ~10 s à générer) : gardé une heure par le réseau de Vercel, puis régénéré en
      // arrière-plan — les robots le reçoivent tout de suite au lieu d'abandonner (« sitemap introuvable »)
      { source: "/sitemap.xml", headers: [{ key: "Vercel-CDN-Cache-Control", value: "max-age=3600, stale-while-revalidate=86400" }] },
      // Photos du site : gardées un jour par le navigateur au lieu d'être revérifiées à chaque page
      { source: "/images/:path*", headers: [{ key: "Cache-Control", value: "public, max-age=86400, stale-while-revalidate=604800" }] },
      { source: "/(dashboard|admin|onboarding|outreach)/:path*", headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }] },
    ];
  },
};

export default nextConfig;
