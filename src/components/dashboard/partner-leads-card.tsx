import Link from "next/link";
import { Handshake, MessageSquareText } from "lucide-react";
import { createAdminClient } from "@/lib/supabase/admin";
import { PARTNERS } from "@/lib/partners";
import { relativeTime } from "@/lib/format";
import { PartnerWelcome } from "./partner-welcome";

/**
 * Espace du partenaire : les demandes reçues grâce à LinkPro B2B (encart sur les fiches de candidature),
 * pour qu'il sache d'où vient chaque contact.
 */
export async function PartnerLeadsCard({ companyId }: { companyId: string }) {
  const p = PARTNERS.find((x) => x.companyId === companyId);
  if (!p) return null;
  const db = createAdminClient();
  const { data: leads } = await db.from("partner_leads").select("id, company_id, service, conversation_id, created_at, opportunity_id").eq("partner_company_id", companyId).order("created_at", { ascending: false }).limit(50);
  const list = leads ?? [];
  const [{ data: cos }, { data: opps }] = await Promise.all([
    list.length ? db.from("companies").select("id, name, city").in("id", list.map((l) => l.company_id)) : Promise.resolve({ data: [] }),
    list.some((l) => l.opportunity_id) ? db.from("opportunities").select("id, title").in("id", list.map((l) => l.opportunity_id).filter((x): x is string => Boolean(x))) : Promise.resolve({ data: [] }),
  ]);
  const co = new Map((cos ?? []).map((c) => [c.id, c]));
  const opp = new Map((opps ?? []).map((o) => [o.id, o.title]));
  return (
    <section className="rounded-2xl bg-white p-5 ring-1 ring-slate-200" data-testid="partner-leads">
      <div className="flex items-start gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-teal-50 text-teal-700"><Handshake className="size-5" aria-hidden /></span>
        <div>
          <h2 className="font-heading text-lg font-bold text-navy">Contacts apportés par LinkPro B2B ({list.length})</h2>
          <p className="text-sm text-slate-600">
            Ces entreprises vous ont écrit depuis votre présentation sur leurs fiches de candidature. Partenariat : commission de {p.commission} % sur les clients apportés.
          </p>
        </div>
      </div>
      <div className="mt-2"><PartnerWelcome firstName={p.person.split(" ")[0]} /></div>
      {list.length === 0 ? (
        <p className="mt-3 text-sm text-slate-500">Aucune demande pour l&apos;instant. Votre offre est présentée sur les dossiers de candidature des membres.</p>
      ) : (
        <ul className="mt-3 divide-y divide-slate-100">
          {list.map((l) => {
            const c = co.get(l.company_id);
            return (
              <li key={l.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                <div className="min-w-0">
                  <p className="font-semibold text-navy">{c?.name ?? "Entreprise"}{c?.city && <span className="font-normal text-slate-500"> · {c.city}</span>}</p>
                  <p className="text-xs text-slate-500">
                    {p.services.find((s) => s.key === l.service)?.title ?? "Demande d'accompagnement"}
                    {l.opportunity_id && opp.get(l.opportunity_id) && <> · {opp.get(l.opportunity_id)}</>} · {relativeTime(l.created_at)}
                  </p>
                </div>
                {l.conversation_id && (
                  <Link href={`/dashboard/messages/${l.conversation_id}`} className="inline-flex items-center gap-1.5 rounded-lg bg-navy px-3 py-1.5 text-xs font-bold text-white">
                    <MessageSquareText className="size-3.5" aria-hidden /> Répondre
                  </Link>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
