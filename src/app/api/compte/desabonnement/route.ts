import { stopAllEmails } from "@/lib/comeback-send";
import { verifyRecipientToken } from "@/lib/outreach/token";

const page = (title: string, text: string, form = "", status = 200) =>
  new Response(
    `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${title} | LinkProB2B</title></head><body style="font-family:Inter,Arial,sans-serif;background:#EEF4F9;margin:0;padding:48px 16px"><div style="max-width:480px;margin:auto;background:#fff;border-radius:16px;padding:28px"><h1 style="color:#0F2D4A;font-size:22px;margin:0 0 12px">${title}</h1><p style="color:#334155;line-height:1.6">${text}</p>${form}</div></body></html>`,
    { status, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } },
  );
const unknown = () => page("Lien inconnu", "Ce lien n'est pas valide. Répondez à notre e-mail et nous arrêtons de vous écrire.", "", 404);
const token = (req: Request) => new URL(req.url).searchParams.get("jeton");

/** La page demande une confirmation : les antivirus des messageries ouvrent les liens tout seuls. */
export async function GET(req: Request) {
  if (!verifyRecipientToken(token(req))) return unknown();
  return page(
    "Ne plus recevoir nos e-mails",
    "Vous ne recevrez plus nos notifications, nos actualités ni nos sélections de marchés. Votre compte reste ouvert.",
    `<form method="post"><button type="submit" style="background:#0F766E;color:#fff;border:0;border-radius:10px;padding:14px 24px;font-size:16px;font-weight:700;cursor:pointer">Confirmer</button></form>`,
  );
}

/** Confirmation de la page, ou désinscription en un clic depuis la messagerie (en-tête List-Unsubscribe-Post). */
export async function POST(req: Request) {
  const userId = verifyRecipientToken(token(req));
  if (!userId || !(await stopAllEmails(userId))) return unknown();
  return page("C'est noté", "Nous ne vous enverrons plus d'e-mails d'information. Vous pouvez les réactiver à tout moment dans les paramètres de votre compte.");
}
