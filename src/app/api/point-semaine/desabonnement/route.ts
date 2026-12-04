import { createAdminClient } from "@/lib/supabase/admin";
import { verifyRecipientToken } from "@/lib/outreach/token";

/** « Le point de la semaine » : désinscription en un clic (lien signé, propre à chaque membre). */
async function unsubscribe(token: string | null): Promise<boolean> {
  const userId = verifyRecipientToken(token);
  if (!userId) return false;
  const db = createAdminClient();
  const { data: u } = await db.from("users").select("notify_prefs").eq("id", userId).maybeSingle();
  if (!u) return false;
  const prefs = { ...((u.notify_prefs ?? {}) as Record<string, unknown>), point_semaine: false };
  const { error } = await db.from("users").update({ notify_prefs: prefs }).eq("id", userId);
  return !error;
}

const page = (ok: boolean) =>
  new Response(
    `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>LinkProB2B</title></head><body style="font-family:Inter,Arial,sans-serif;background:#EEF4F9;margin:0;padding:48px 16px"><div style="max-width:480px;margin:auto;background:#fff;border-radius:16px;padding:28px"><h1 style="color:#0F2D4A;font-size:22px">${ok ? "C'est noté" : "Lien inconnu"}</h1><p style="color:#334155">${ok ? "Vous ne recevrez plus « Le point de la semaine ». Vos alertes et vos rappels de dates limites continuent normalement." : "Ce lien n'est pas valide."}</p><p><a href="/dashboard" style="color:#0F766E;font-weight:700">Retour à mon espace</a></p></div></body></html>`,
    { status: ok ? 200 : 404, headers: { "content-type": "text/html; charset=utf-8" } },
  );

export async function GET(req: Request) {
  return page(await unsubscribe(new URL(req.url).searchParams.get("jeton")));
}

export async function POST(req: Request) {
  const ok = await unsubscribe(new URL(req.url).searchParams.get("jeton"));
  return new Response(ok ? "OK" : "Lien inconnu", { status: ok ? 200 : 404 });
}
