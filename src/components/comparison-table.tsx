import { cn } from "@/lib/cn";
import { typo } from "@/lib/article-layout";

const OURS = "LinkProB2B";

/** « Gratuit » en pastille, « Non annoncé » en retrait : la réponse se voit avant d'être lue. */
function Cell({ text }: { text: string }) {
  if (/^Gratuit\b/.test(text)) {
    const rest = text.replace(/^Gratuit,?\s*/, "");
    return (
      <>
        <span className="inline-block rounded-full bg-teal-700 px-2.5 py-0.5 text-xs font-bold text-white">Gratuit</span>
        {rest && <span className="mt-1 block text-slate-600">{rest.charAt(0).toUpperCase() + rest.slice(1)}</span>}
      </>
    );
  }
  if (/^(Non annoncé|Pas de prix)/.test(text)) return <span className="text-slate-500">{text}</span>;
  return <>{typo(text)}</>;
}

/** Tableau comparatif : un vrai tableau sur grand écran, une fiche par ligne sur téléphone (même contenu, lu une seule fois). */
export function ComparisonTable({ caption, head, rows }: { caption: string; head: string[]; rows: string[][] }) {
  const ourCol = head.indexOf(OURS);
  return (
    <div className="sm:overflow-x-auto sm:rounded-3xl sm:border sm:border-slate-200 sm:bg-white sm:shadow-sm" data-testid="comparison-table">
      <table className="w-full text-left text-[15px] leading-6 text-slate-700 [overflow-wrap:normal] max-sm:block">
        <caption className="sr-only">{caption}</caption>
        <thead className="max-sm:hidden">
          <tr>
            {head.map((h, i) => (
              <th key={h} scope="col" className={cn("px-4 py-4 text-sm font-bold", i === ourCol ? "bg-teal text-navy" : "bg-navy text-white")}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="max-sm:block max-sm:space-y-3">
          {rows.map((r) => {
            const ours = r[0] === OURS;
            return (
              <tr
                key={r[0]}
                className={cn(
                  "align-top max-sm:block max-sm:rounded-2xl max-sm:p-4 max-sm:shadow-sm sm:border-t sm:border-slate-200",
                  ours ? "bg-teal-50 max-sm:ring-2 max-sm:ring-teal" : "max-sm:bg-white max-sm:ring-1 max-sm:ring-slate-200",
                )}
              >
                <th scope="row" className="font-heading font-bold text-navy max-sm:block max-sm:pb-2 max-sm:text-lg sm:px-4 sm:py-4">
                  {r[0]}
                </th>
                {r.slice(1).map((c, i) => (
                  <td
                    key={head[i + 1]}
                    data-label={head[i + 1]}
                    className={cn(
                      "max-sm:grid max-sm:grid-cols-[6.75rem_minmax(0,1fr)] max-sm:gap-3 max-sm:border-t max-sm:border-slate-200/70 max-sm:py-2 max-sm:before:text-[13px] max-sm:before:font-semibold max-sm:before:text-slate-500 max-sm:before:content-[attr(data-label)] sm:px-4 sm:py-4",
                      i + 1 === ourCol && "bg-teal-50 max-sm:-mx-4 max-sm:rounded-b-2xl max-sm:px-4 max-sm:last:-mb-4 max-sm:last:pb-4 max-sm:before:text-teal-700",
                    )}
                  >
                    <span className="block">
                      <Cell text={c} />
                    </span>
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
