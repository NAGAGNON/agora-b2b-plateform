import Link from "next/link";
import { requireAdmin } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { formatDateTime } from "@/lib/format";
import { CERESIO, LEAD_STATUS } from "@/lib/partners";
import { PartnerLeadForm } from "@/components/admin/partner-lead-form";

export const metadata = { title: "Partenaires — suivi" };
export const dynamic = "force-dynamic";

const EVENT_LABEL: Record<string, string> = {
  shown: "Encart affiché",
  opened: "Offre ouverte",
  dismissed: "Fermé",
  later: "Plus tard",
  service_click: "Service choisi",
  message_sent: "Message envoyé",
};
const STAGE_LABEL: Record<string, string> = {
  DETECTED: "Consultée", INTERESTED: "Intéressé", PREPARING: "En préparation", RESPONSE_SENT: "Déposée",
  DISCUSSION: "En discussion", NEGOTIATION: "Négociation", WON: "Gagnée", LOST: "Perdue",
};
const nowMs = () => Date.now();
const eur = (n: number) => n.toLocaleString("fr-FR", { style: "currency", currency: "EUR" });

/** Suivi des partenaires recommandés : qui a vu, ouvert, écrit, et les clients signés (commission). */
export default async function PartnersAdminPage() {
  await requireAdmin();
  const db = createAdminClient();
  const p = CERESIO;
  const since = new Date(nowMs() - 30 * 86_400_000).toISOString();
  const [{ data: events }, { data: leads }] = await Promise.all([
    db.from("partner_events").select("event, company_id, user_id, opportunity_id, service, stage, created_at").eq("partner_company_id", p.companyId).gte("created_at", since).order("created_at", { ascending: false }).limit(2000),
    db.from("partner_leads").select("*").eq("partner_company_id", p.companyId).order("updated_at", { ascending: false }),
  ]);
  const { data: internalUsers } = await db.from("users").select("id").eq("is_internal", true);
  const internalIds = new Set((internalUsers ?? []).map((u) => u.id));
  const ev = (events ?? []).filter((e) => !(e.user_id && internalIds.has(e.user_id)));
  const ls = leads ?? [];
  const companyIds = [...new Set([...ev.map((e) => e.company_id), ...ls.map((l) => l.company_id)].filter((x): x is string => Boolean(x)))];
  const oppIds = [...new Set([...ev.map((e) => e.opportunity_id), ...ls.map((l) => l.opportunity_id)].filter((x): x is string => Boolean(x)))];
  const convIds = ls.map((l) => l.conversation_id).filter((x): x is string => Boolean(x));
  const [{ data: cos }, { data: opps }, { data: msgs }] = await Promise.all([
    companyIds.length ? db.from("companies").select("id, name, slug, city").in("id", companyIds) : Promise.resolve({ data: [] }),
    oppIds.length ? db.from("opportunities").select("id, title").in("id", oppIds.slice(0, 300)) : Promise.resolve({ data: [] }),
    convIds.length ? db.from("messages").select("conversation_id, sender_company_id, created_at").in("conversation_id", convIds) : Promise.resolve({ data: [] }),
  ]);
  const co = new Map((cos ?? []).map((c) => [c.id, c]));
  const opp = new Map((opps ?? []).map((o) => [o.id, o.title]));
  const unique = (k: string) => new Set(ev.filter((e) => e.event === k).map((e) => e.user_id)).size;
  const funnel = [
    ["Ont vu l'encart", unique("shown")],
    ["Ont ouvert l'offre", unique("opened")],
    ["Ont choisi un service", unique("service_click")],
    ["Ont écrit", unique("message_sent")],
    ["Clients signés", ls.filter((l) => l.status === "CLIENT").length],
  ] as const;
  const signed = ls.filter((l) => l.status === "CLIENT");
  const total = signed.reduce((s, l) => s + Number(l.amount_eur ?? 0), 0);
  const commission = signed.reduce((s, l) => s + (Number(l.amount_eur ?? 0) * Number(l.commission_rate)) / 100, 0);
  const svc = (k: string | null) => p.services.find((s) => s.key === k)?.title ?? (k || "—");

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-navy">Partenaires : {p.brand} ({p.person})</h1>
        <p className="mt-1 text-sm text-slate-600">
          Encart affiché sur les fiches de candidature. Commission convenue : {p.commission} % des clients apportés. Chiffres des 30 derniers jours (personnes uniques).
        </p>
      </div>
      <section className="grid gap-3 sm:grid-cols-5" data-testid="partner-funnel">
        {funnel.map(([label, n]) => (
          <div key={label} className="rounded-2xl bg-white p-4 ring-1 ring-slate-200">
            <p className="text-2xl font-bold text-navy">{n}</p>
            <p className="text-xs text-slate-600">{label}</p>
          </div>
        ))}
      </section>
      <section className="rounded-2xl bg-white p-4 ring-1 ring-slate-200">
        <p className="text-sm text-slate-700">Montant signé : <strong>{eur(total)}</strong> · Commission due : <strong className="text-teal-700">{eur(commission)}</strong></p>
      </section>

      <section className="rounded-2xl bg-white p-5 ring-1 ring-slate-200">
        <h2 className="text-lg font-bold text-navy">Contacts apportés ({ls.length})</h2>
        {ls.length === 0 ? <p className="mt-2 text-sm text-slate-500">Aucun message envoyé pour l&apos;instant.</p> : (
          <ul className="mt-3 divide-y divide-slate-100">
            {ls.map((l) => {
              const c = co.get(l.company_id);
              const m = (msgs ?? []).filter((x) => x.conversation_id === l.conversation_id);
              const fromPartner = m.filter((x) => x.sender_company_id === p.companyId).length;
              return (
                <li key={l.id} className="space-y-2 py-3">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <p className="font-semibold text-navy">
                      {c ? <Link href={`/entreprises/${c.slug}`} className="hover:underline">{c.name}</Link> : "Entreprise"} {c?.city && <span className="text-sm font-normal text-slate-500">· {c.city}</span>}
                    </p>
                    <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-700">{LEAD_STATUS[l.status] ?? l.status}</span>
                  </div>
                  <p className="text-sm text-slate-600">
                    Service : {svc(l.service)}{l.opportunity_id && <> · Offre : {opp.get(l.opportunity_id) ?? "—"}</>} · Premier contact {formatDateTime(l.created_at)}
                  </p>
                  <p className="text-xs text-slate-500">
                    {m.length} message(s) échangé(s), dont {fromPartner} de {p.person.split(" ")[0]}
                    {m.length > 0 && ` · dernier le ${formatDateTime(m.map((x) => x.created_at).sort().at(-1)!)}`}
                  </p>
                  <PartnerLeadForm id={l.id} status={l.status} amount={l.amount_eur} note={l.note} />
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section className="rounded-2xl bg-white p-5 ring-1 ring-slate-200">
        <h2 className="text-lg font-bold text-navy">Journal (derniers événements)</h2>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="text-xs text-slate-500"><tr><th className="py-1 pr-3">Quand</th><th className="pr-3">Entreprise</th><th className="pr-3">Action</th><th className="pr-3">Service</th><th className="pr-3">Avancement candidature</th><th>Offre</th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {ev.slice(0, 150).map((e, i) => (
                <tr key={i}>
                  <td className="py-1.5 pr-3 whitespace-nowrap">{formatDateTime(e.created_at)}</td>
                  <td className="pr-3">{(e.company_id && co.get(e.company_id)?.name) ?? "—"}</td>
                  <td className="pr-3">{EVENT_LABEL[e.event] ?? e.event}</td>
                  <td className="pr-3">{e.service ? svc(e.service) : "—"}</td>
                  <td className="pr-3">{e.stage ? (STAGE_LABEL[e.stage] ?? e.stage) : "—"}</td>
                  <td className="max-w-xs truncate">{(e.opportunity_id && opp.get(e.opportunity_id)) ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
