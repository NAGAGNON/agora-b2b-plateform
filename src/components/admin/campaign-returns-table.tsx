import Link from "next/link";
import { createAdminClient } from "@/lib/supabase/admin";
import { formatDateTime } from "@/lib/format";
import { prettyName } from "@/lib/outreach/names";

const KIND: Record<string, string> = { INTRO: "Demande de mise en relation", MESSAGE: "Message", REPLY: "Réponse positive", QUESTION: "Question" };

/** Retours des campagnes et ce que chaque client en fait : l'a-t-il vu, s'est-il connecté depuis, a-t-il pris contact. */
export async function CampaignReturnsTable() {
  const db = createAdminClient();
  const { data: rows } = await db.from("company_contacts").select("id, company_id, kind, company, email, phone, created_at, seen_at, handled_at, outcome, snoozed_until, reminders").order("created_at", { ascending: false }).limit(100);
  const ids = [...new Set((rows ?? []).map((r) => r.company_id))];
  const [{ data: companies }, { data: members }] = ids.length
    ? await Promise.all([db.from("companies").select("id, name, slug").in("id", ids), db.from("company_members").select("company_id, users(last_seen_at)").in("company_id", ids)])
    : [{ data: [] }, { data: [] }];
  const name = new Map((companies ?? []).map((c) => [c.id, c]));
  const seen = new Map<string, string>();
  for (const m of members ?? []) {
    const at = (m.users as unknown as { last_seen_at: string | null } | null)?.last_seen_at;
    if (at && at > (seen.get(m.company_id) ?? "")) seen.set(m.company_id, at);
  }
  const open = (rows ?? []).filter((r) => !r.handled_at).length;
  return (
    <section className="rounded-2xl bg-white p-5 ring-1 ring-slate-200" aria-labelledby="retours-campagnes" data-testid="admin-returns">
      <h2 id="retours-campagnes" className="flex flex-wrap items-center gap-2 text-lg font-bold text-navy">
        Retours des entreprises {open > 0 && <span className="rounded-full bg-teal px-2 py-0.5 text-sm text-navy">{open} sans suite</span>}
      </h2>
      <p className="mt-1 text-sm text-slate-600">Chaque client est prévenu par e-mail, dans sa messagerie et par une fenêtre à sa connexion, puis relancé deux fois au plus tant qu&apos;il n&apos;a pas indiqué la suite. Les refus et les messages d&apos;absence n&apos;apparaissent pas ici.</p>
      {!rows?.length ? (
        <p className="mt-3 text-sm text-slate-500">Aucun retour pour le moment.</p>
      ) : (
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[52rem] text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-left text-xs text-slate-500">
                {["Reçu le", "Client", "Entreprise qui répond", "Type", "Client connecté depuis", "Retour vu", "Suite donnée"].map((h) => (
                  <th key={h} className="py-2 pr-3 font-semibold">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 align-top">
              {rows.map((r) => {
                const last = seen.get(r.company_id);
                const back = Boolean(last && last > r.created_at);
                const c = name.get(r.company_id);
                return (
                  <tr key={r.id}>
                    <td className="py-2 pr-3 whitespace-nowrap text-slate-600">{formatDateTime(r.created_at)}</td>
                    <td className="py-2 pr-3 font-semibold text-navy">{c ? <Link href={`/entreprises/${c.slug}`} className="hover:underline">{c.name}</Link> : "Entreprise"}</td>
                    <td className="py-2 pr-3">
                      <p className="font-semibold text-navy">{prettyName(r.company)}</p>
                      <p className="text-xs break-all text-slate-600">{[r.phone, r.email].filter(Boolean).join(" · ")}</p>
                    </td>
                    <td className="py-2 pr-3">{KIND[r.kind] ?? r.kind}</td>
                    <td className={back ? "py-2 pr-3 text-teal-700" : "py-2 pr-3 text-rose-700"}>{back ? `Oui, ${formatDateTime(last!)}` : "Non"}</td>
                    <td className={r.seen_at ? "py-2 pr-3 text-teal-700" : "py-2 pr-3 text-rose-700"}>{r.seen_at ? formatDateTime(r.seen_at) : "Pas encore"}</td>
                    <td className="py-2">
                      {r.outcome === "TALKED" ? <strong className="text-teal-700">Échange fait</strong> : r.outcome === "NOT_RELEVANT" ? "Pas intéressé" : r.snoozed_until ? "A essayé, sans réponse" : "À faire"}
                      {r.reminders > 0 && !r.handled_at && <p className="text-xs text-slate-500">{r.reminders} rappel{r.reminders > 1 ? "s" : ""} envoyé{r.reminders > 1 ? "s" : ""}</p>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
