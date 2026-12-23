import { NextResponse } from "next/server";
import { z } from "zod";
import { getSession } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { prettyCity, prettyName } from "@/lib/outreach/names";

const STEP: Record<number, string> = { 1: "Premier e-mail", 2: "Relance", 3: "Dernier message", 4: "Lien de mise en relation" };
const fmt = (d: string | null) => (d ? new Date(d).toLocaleDateString("fr-FR", { timeZone: "Europe/Paris" }) : "");
/** Cellule CSV pour Excel (séparateur « ; », guillemets doublés ; une formule n'est jamais exécutée). */
const cell = (v: string | null | undefined) => {
  const t = (v ?? "").replace(/\r?\n/g, " ");
  return `"${(/^[=+\-@]/.test(t) ? `'${t}` : t).replace(/"/g, '""')}"`;
};

/**
 * Export Excel (CSV) des entreprises contactées par une campagne de visibilité : coordonnées publiques
 * et historique (envoi, étape de la séquence, fiche ouverte, réponse). Réservé à l'entreprise cliente.
 */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  if (!z.uuid().safeParse(id).success) return new NextResponse("Introuvable", { status: 404 });
  const session = await getSession();
  if (!session) return NextResponse.redirect(new URL(`/connexion?suite=${encodeURIComponent(`/dashboard/visibilite/${id}`)}`, req.url));
  if (!session.activeCompany) return NextResponse.redirect(new URL("/onboarding/entreprise", req.url));
  // Lecture avec les droits de l'entreprise : une autre entreprise n'exporte jamais cette campagne
  const { data: b } = await (await createClient())
    .from("visibility_boosts")
    .select("id, company_id")
    .eq("id", id)
    .eq("company_id", session.activeCompany.company.id)
    .maybeSingle();
  if (!b) return new NextResponse("Introuvable", { status: 404 });
  const admin = createAdminClient();
  const { data: camp } = await admin.from("outreach_campaigns").select("id").eq("kind", "BOOST").eq("boost_id", b.id).maybeSingle();
  const rows: string[] = [["Dernier envoi le", "Entreprise", "Ville", "E-mail", "Téléphone", "Site", "Dernière étape", "Fiche ouverte le", "Réponse le", "Désinscrite"].map(cell).join(";")];
  if (camp) {
    const { data: recips } = await admin
      .from("outreach_recipients")
      .select("prospect_id, sent_at, sequence_step, status, clicked_at, replied_at, refused_at, unsubscribed_at")
      .eq("campaign_id", camp.id)
      .not("sent_at", "is", null)
      .order("sent_at", { ascending: false })
      .limit(5000);
    const ids = [...new Set((recips ?? []).map((r) => r.prospect_id))];
    const pros = new Map<string, { name: string | null; city: string | null; email: string | null; phone: string | null; website: string | null }>();
    for (let i = 0; i < ids.length; i += 500) {
      const { data } = await admin.from("outreach_prospects").select("id, name, city, email, phone, website").in("id", ids.slice(i, i + 500));
      for (const p of data ?? []) pros.set(p.id, p);
    }
    for (const r of recips ?? []) {
      const p = pros.get(r.prospect_id);
      // Étape atteinte : la valeur stockée est la prochaine à envoyer tant que l'e-mail est en attente
      const step = r.status === "PENDING" || r.status === "QUEUED" ? Math.max(1, (r.sequence_step ?? 1) - 1) : (r.sequence_step ?? 1);
      rows.push(
        [fmt(r.sent_at), prettyName(p?.name), prettyCity(p?.city), p?.email ?? "", p?.phone ?? "", p?.website ?? "", STEP[step] ?? "", fmt(r.clicked_at), r.refused_at ? "" : fmt(r.replied_at), r.unsubscribed_at || r.refused_at ? "Oui" : ""]
          .map(cell)
          .join(";"),
      );
    }
  }
  // BOM : Excel lit correctement les accents
  return new NextResponse("﻿" + rows.join("\r\n"), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="campagne-linkprob2b-${new Date().toISOString().slice(0, 10)}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
