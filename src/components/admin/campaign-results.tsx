import Link from "next/link";
import { CopyText } from "@/components/admin/copy-text";
import { campaignPitch, campaignTotals } from "@/lib/campaign-results-text";
import { logServerError } from "@/lib/errors";
import { createAdminClient } from "@/lib/supabase/admin";

const nf = new Intl.NumberFormat("fr-FR");

/** Ce que les campagnes ont apporté depuis le début, au total et client par client : chiffres réels, mis à jour seuls. */
export async function CampaignResults() {
  const { data, error } = await createAdminClient().rpc("campaign_results");
  if (error) logServerError("campaign results", error);
  const rows = data ?? [];
  if (!rows.length) return null;
  const t = campaignTotals(rows);
  const pitch = campaignPitch(t);
  const tiles = [
    { v: t.clients, l: "clients présentés", d: "entreprises avec une campagne" },
    { v: t.presented, l: "entreprises contactées", d: "par e-mail, au nom du client" },
    { v: t.visits, l: "fiches regardées", d: "par une vraie personne" },
    { v: t.useful, l: "retours utiles", d: "réponse, question ou mise en relation", strong: true },
  ];
  return (
    <section className="rounded-2xl bg-white p-5 ring-1 ring-slate-200" aria-labelledby="bilan-campagnes" data-testid="campaign-results">
      <h2 id="bilan-campagnes" className="text-lg font-bold text-navy">
        Ce que nos campagnes apportent
      </h2>
      <p className="mt-1 text-sm text-slate-600">Visible seulement ici, jamais par les clients. Depuis le début, tous clients confondus. Les refus ({nf.format(t.refused)}) et les messages d&apos;absence ne comptent pas comme des retours.</p>
      <dl className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {tiles.map((x) => (
          <div key={x.l} className={x.strong ? "flex flex-col-reverse justify-end rounded-xl bg-navy p-4 text-white" : "flex flex-col-reverse justify-end rounded-xl bg-sky p-4 text-navy"}>
            <dt className="mt-1 text-sm font-semibold">
              {x.l}
              <span className={x.strong ? "block text-xs font-normal text-slate-200" : "block text-xs font-normal text-slate-600"}>{x.d}</span>
            </dt>
            <dd className={x.strong ? "font-heading text-3xl font-extrabold text-teal tabular-nums" : "font-heading text-3xl font-extrabold tabular-nums"}>{nf.format(x.v)}</dd>
          </div>
        ))}
      </dl>
      {pitch && (
        <div className="mt-4 flex flex-col gap-3 rounded-xl border border-slate-200 p-4 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm text-slate-700">
            <span className="block text-xs font-semibold text-slate-500">Phrase prête à réutiliser</span>
            {pitch}
          </p>
          <CopyText text={pitch} />
        </div>
      )}
      <details className="group mt-4">
        <summary className="cursor-pointer text-sm font-semibold text-teal-700 hover:underline">Voir client par client</summary>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[40rem] text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-left text-xs text-slate-500">
                <th className="py-2 pr-3 font-semibold">Client</th>
                {["Contactées", "Fiches regardées", "Retours utiles", "Dont traités par le client", "Refus"].map((h) => (
                  <th key={h} className="py-2 pr-3 text-right font-semibold">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 tabular-nums">
              {rows.map((r) => (
                <tr key={r.company_id}>
                  <td className="py-2 pr-3 font-semibold text-navy">
                    <Link href={`/entreprises/${r.slug}`} className="hover:underline">{r.company}</Link>
                  </td>
                  <td className="py-2 pr-3 text-right">{nf.format(r.presented)}</td>
                  <td className="py-2 pr-3 text-right">{nf.format(r.visits)}</td>
                  <td className={r.useful ? "py-2 pr-3 text-right font-bold text-teal-700" : "py-2 pr-3 text-right text-slate-500"}>{nf.format(r.useful)}</td>
                  <td className="py-2 pr-3 text-right">{r.useful ? nf.format(r.handled) : ""}</td>
                  <td className="py-2 pr-3 text-right">{nf.format(r.refused)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </section>
  );
}
