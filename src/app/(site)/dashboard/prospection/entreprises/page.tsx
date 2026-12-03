import Link from "next/link";
import { Building2, Mail } from "lucide-react";
import { requireCompany } from "@/lib/auth";
import { getSectors } from "@/lib/queries/platform";
import { loadHub, type Contacted } from "@/lib/prospection-hub";
import { HubNav } from "@/components/prospection/hub-nav";
import { FollowButton } from "@/components/prospection/follow-button";
import { cn } from "@/lib/cn";

export const metadata = { title: "Entreprises contactées" };
export const dynamic = "force-dynamic";

const nf = (n: number) => n.toLocaleString("fr-FR");
const STATES: { key: Contacted["state"] | "all"; label: string; style: string }[] = [
  { key: "all", label: "Toutes", style: "" },
  { key: "sent", label: "E-mail envoyé", style: "bg-sky text-navy" },
  { key: "read", label: "A lu", style: "bg-teal-50 text-teal-800 ring-1 ring-teal-200" },
  { key: "clicked", label: "A ouvert votre fiche", style: "bg-teal text-navy" },
  { key: "member", label: "Vue dans son espace", style: "bg-slate-100 text-slate-700" },
];
const PAGE = 100;

/** Toutes les entreprises contactées par les campagnes, avec l'état de chacune et un bouton pour les suivre. */
export default async function ContactedPage(props: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await props.searchParams;
  const session = await requireCompany("/dashboard/prospection/entreprises");
  const company = session.activeCompany.company;
  const sectors = await getSectors();
  const sectorLabel = new Map(sectors.map((s) => [s.slug, s.label]));
  const label = (t: unknown, opp: string | null) => {
    if (opp) return "Mon besoin publié";
    const g = (t ?? {}) as { sectors?: string[]; regions?: string[] };
    const parts = [...(g.sectors ?? []).slice(0, 2).map((s) => sectorLabel.get(s) ?? s), ...(g.regions ?? []).slice(0, 2)];
    return parts.length ? parts.join(" · ") : "Toutes entreprises";
  };
  const hub = await loadHub(company.id, label);
  const etat = typeof sp.etat === "string" && STATES.some((s) => s.key === sp.etat) ? sp.etat : "all";
  const camp = typeof sp.campagne === "string" ? sp.campagne : null;
  const q = typeof sp.q === "string" ? sp.q.trim().toLowerCase() : "";
  const page = Math.max(1, Number(sp.page) || 1);
  const rows = hub.contacted.filter(
    (c) => (etat === "all" || c.state === etat) && (!camp || c.campaignId === camp) && (!q || `${c.name} ${c.city ?? ""} ${c.activity ?? ""}`.toLowerCase().includes(q)),
  );
  const shown = rows.slice((page - 1) * PAGE, page * PAGE);
  const href = (p: Record<string, string | null>) => {
    const u = new URLSearchParams();
    const v = { etat, campagne: camp, q: q || null, ...p };
    for (const [k, x] of Object.entries(v)) if (x && x !== "all") u.set(k, x);
    const s = u.toString();
    return `/dashboard/prospection/entreprises${s ? `?${s}` : ""}`;
  };
  const count = (k: string) => (k === "all" ? hub.contacted.length : hub.contacted.filter((c) => c.state === k).length);

  return (
    <div className="flex min-w-0 flex-col gap-6">
      <HubNav active="entreprises" />
      <div>
        <h1 className="font-heading text-3xl font-extrabold text-navy">Entreprises contactées</h1>
        <p className="mt-1 text-slate-600">Toutes les entreprises que vos campagnes ont contactées, et où en est chacune. Cliquez sur « Suivre » pour l&apos;ajouter à vos contacts.</p>
      </div>

      <div className="flex flex-wrap gap-2">
        {STATES.map((s) => (
          <Link key={s.key} href={href({ etat: s.key, page: null })} className={cn("rounded-full px-3.5 py-2 text-sm font-semibold ring-1 transition", etat === s.key ? "bg-navy text-white ring-navy" : "bg-white text-navy ring-slate-200 hover:ring-teal")}>
            {s.label} <span className="tabular-nums opacity-70">· {nf(count(s.key))}</span>
          </Link>
        ))}
      </div>

      <form className="flex flex-wrap gap-2" action="/dashboard/prospection/entreprises">
        {etat !== "all" && <input type="hidden" name="etat" value={etat} />}
        <input name="q" defaultValue={q} placeholder="Rechercher une entreprise, une ville…" className="min-w-0 flex-1 rounded-xl bg-white px-3 py-2.5 text-sm ring-1 ring-slate-200 focus:ring-2 focus:ring-teal focus:outline-none" />
        {hub.campaigns.length > 1 && (
          <select name="campagne" defaultValue={camp ?? ""} className="rounded-xl bg-white px-3 py-2.5 text-sm ring-1 ring-slate-200">
            <option value="">Toutes les campagnes</option>
            {hub.campaigns.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
          </select>
        )}
        <button className="rounded-xl bg-navy px-4 py-2.5 text-sm font-bold text-white">Filtrer</button>
      </form>

      {shown.length === 0 ? (
        <p className="rounded-3xl bg-white p-8 text-center text-slate-600 ring-1 ring-slate-200">Aucune entreprise pour ce filtre.</p>
      ) : (
        <ul className="divide-y divide-slate-100 overflow-hidden rounded-3xl bg-white shadow-sm ring-1 ring-slate-200" data-testid="contacted-list">
          {shown.map((c, i) => {
            const st = STATES.find((s) => s.key === c.state)!;
            return (
              <li key={`${c.name}-${c.at}-${i}`} className="flex flex-wrap items-center gap-3 px-4 py-3">
                <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-sky text-navy" aria-hidden>{c.state === "member" ? <Building2 className="size-5" /> : <Mail className="size-5" />}</span>
                <div className="min-w-0 flex-1">
                  <p className="font-semibold break-words text-navy">{c.name}</p>
                  <p className="text-xs text-slate-500">
                    {[c.city, c.activity].filter(Boolean).join(" · ")}
                    {(c.city || c.activity) && " · "}
                    {new Date(c.at).toLocaleDateString("fr-FR", { day: "numeric", month: "short", year: "numeric" })}
                    {hub.campaigns.length > 1 && <> · {c.campaignLabel}</>}
                  </p>
                </div>
                <span className={cn("rounded-full px-2.5 py-1 text-xs font-bold", st.style)}>{st.label}</span>
                <FollowButton organization={c.name} city={c.city} />
              </li>
            );
          })}
        </ul>
      )}
      {rows.length > PAGE && (
        <nav className="flex items-center justify-between text-sm" aria-label="Pages">
          {page > 1 ? <Link href={href({ page: String(page - 1) })} className="font-semibold text-teal-700">← Précédent</Link> : <span />}
          <span className="text-slate-500">Page {page} / {Math.ceil(rows.length / PAGE)}</span>
          {page * PAGE < rows.length ? <Link href={href({ page: String(page + 1) })} className="font-semibold text-teal-700">Suivant →</Link> : <span />}
        </nav>
      )}
    </div>
  );
}
