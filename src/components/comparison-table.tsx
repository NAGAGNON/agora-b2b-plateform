/** Tableau comparatif : un vrai tableau sur grand écran, une fiche par ligne sur téléphone (même contenu, lu une seule fois). */
export function ComparisonTable({ caption, head, rows }: { caption: string; head: string[]; rows: string[][] }) {
  return (
    <div className="sm:overflow-x-auto sm:rounded-2xl sm:ring-1 sm:ring-slate-200" data-testid="comparison-table">
      <table className="w-full text-left text-sm [overflow-wrap:normal] max-sm:block">
        <caption className="sr-only">{caption}</caption>
        <thead className="bg-navy text-white max-sm:hidden">
          <tr>
            {head.map((h) => (
              <th key={h} scope="col" className="px-4 py-3 font-semibold">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="max-sm:block max-sm:space-y-4">
          {rows.map((r) => (
            <tr key={r[0]} className="align-top max-sm:block max-sm:rounded-2xl max-sm:bg-white max-sm:p-4 max-sm:ring-1 max-sm:ring-slate-200 sm:border-t sm:border-slate-200 sm:odd:bg-white sm:even:bg-slate-50">
              <th scope="row" className="font-bold text-navy [overflow-wrap:normal] max-sm:block max-sm:pb-2 max-sm:text-base sm:px-4 sm:py-3">
                {r[0]}
              </th>
              {r.slice(1).map((c, i) => (
                <td key={head[i + 1]} data-label={head[i + 1]} className="max-sm:block max-sm:py-1.5 max-sm:before:block max-sm:before:text-xs max-sm:before:font-semibold max-sm:before:text-slate-500 max-sm:before:content-[attr(data-label)] sm:px-4 sm:py-3">
                  {c}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
