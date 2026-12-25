import Link from "next/link";
import { requireAdmin } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { PERIODS, interpret, periodByKey, stepFor } from "@/lib/admin/evolution";
import { PrintButton } from "@/components/admin/print-button";
import { cn } from "@/lib/cn";

export const metadata = { title: "Évolution" };
export const dynamic = "force-dynamic";
/** Teinte de la courbe, éclaircie en mode sombre (`--chart-own`, voir dark.css). */
const chartColor = (hex: string) => `color-mix(in oklab, ${hex} var(--chart-own, 100%), white)`;

const nowMs = () => Date.now();

type Row = { bucket: string; inscriptions: number; entreprises: number; visites: number; actifs: number; revenants: number; candidatures: number; messages: number; revenus_cents: number };

const SERIES: { key: keyof Omit<Row, "bucket">; title: string; unit: string; color: string; money?: boolean; help: string }[] = [
  { key: "inscriptions", title: "Inscriptions", unit: "inscriptions", color: chartColor("#2bb3a3"), help: "Nouveaux comptes (hors comptes internes et de démonstration)." },
  { key: "entreprises", title: "Entreprises créées", unit: "entreprises", color: chartColor("#3b6cff"), help: "Fiches entreprise créées par les inscrits." },
  { key: "visites", title: "Visites humaines", unit: "visites", color: chartColor("#6d5dfc"), help: "Visites du site, robots exclus." },
  { key: "actifs", title: "Membres actifs", unit: "membres actifs", color: chartColor("#0f766e"), help: "Membres connectés ayant fait au moins une action (recherche, consultation…), par tranche." },
  { key: "revenants", title: "Membres qui reviennent", unit: "membres revenus", color: chartColor("#1d4ed8"), help: "Membres actifs inscrits depuis plus d'un jour : ils reviennent d'eux-mêmes." },
  { key: "candidatures", title: "Candidatures suivies", unit: "candidatures", color: chartColor("#7c3aed"), help: "Offres ajoutées au suivi des candidatures." },
  { key: "messages", title: "Messages entre entreprises", unit: "messages", color: chartColor("#0891b2"), help: "Messages envoyés via la messagerie du site." },
  { key: "revenus_cents", title: "Revenus encaissés (HT)", unit: "de revenus", color: chartColor("#059669"), money: true, help: "Factures payées (Stripe). Restera à 0 tant que l'offre payante n'est pas lancée." },
];

const fmtBucket = (iso: string, stepHours: number) => {
  const d = new Date(iso);
  return stepHours < 24
    ? d.toLocaleString("fr-FR", { timeZone: "Europe/Paris", day: "numeric", month: "short", hour: "2-digit" })
    : d.toLocaleDateString("fr-FR", { timeZone: "Europe/Paris", day: "numeric", month: "short" });
};

function Chart({ values, labels, color, money }: { values: number[]; labels: string[]; color: string; money?: boolean }) {
  const W = 640, H = 180, pad = 26;
  const max = Math.max(1, ...values);
  const bw = (W - pad * 2) / Math.max(1, values.length);
  return (
    <svg viewBox={`0 0 ${W} ${H + 24}`} className="h-auto w-full" role="img" aria-label="Graphique">
      {[0.5, 1].map((t) => (
        <g key={t}>
          <line x1={pad} x2={W - pad} y1={H - (H - 10) * t} y2={H - (H - 10) * t} stroke="var(--color-slate-200)" strokeDasharray="4 4" />
          <text x={2} y={H - (H - 10) * t + 4} fontSize="10" fill="var(--text-color-slate-500)">
            {Math.round(max * t)}
            {money ? "€" : ""}
          </text>
        </g>
      ))}
      <line x1={pad} x2={W - pad} y1={H} y2={H} stroke="var(--color-slate-300)" />
      {values.map((v, i) => {
        const h = ((H - 10) * v) / max;
        return (
          <g key={i}>
            <rect x={pad + i * bw + bw * 0.15} y={H - h} width={bw * 0.7} height={Math.max(h, v ? 2 : 0)} rx={3} fill={color}>
              <title>{`${labels[i]} : ${v}${money ? " €" : ""}`}</title>
            </rect>
          </g>
        );
      })}
      {[0, Math.floor(values.length / 2), values.length - 1]
        .filter((i, k, a) => i >= 0 && a.indexOf(i) === k)
        .map((i) => (
          <text key={i} x={pad + i * bw + bw / 2} y={H + 16} fontSize="10" fill="var(--text-color-slate-500)" textAnchor="middle">
            {labels[i]}
          </text>
        ))}
    </svg>
  );
}

/**
 * Évolution du site en graphiques (administration) : inscriptions, entreprises, visites, membres actifs
 * et revenus, sur la période choisie, avec une lecture simple et une projection sous chaque graphique.
 * Données réelles uniquement ; impression / PDF depuis le navigateur.
 */
export default async function EvolutionPage(props: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireAdmin();
  const sp = await props.searchParams;
  const period = periodByKey(typeof sp.p === "string" ? sp.p : undefined);
  const step = stepFor(period.hours);
  const since = new Date(nowMs() - period.hours * 3_600_000).toISOString();
  const { data, error } = await createAdminClient().rpc("admin_evolution", { p_since: since, p_step: step.interval });
  // La dernière tranche commence « maintenant » et serait vide : on l'écarte
  const rows = ((data ?? []) as Row[]).filter((r) => new Date(r.bucket).getTime() < nowMs() - 60_000);
  const labels = rows.map((r) => fmtBucket(r.bucket, step.hours));

  return (
    <div className="space-y-6 print:space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-heading text-2xl font-bold text-navy">Évolution de LinkProB2B</h1>
          <p className="text-sm text-slate-600">
            {period.label}, par {step.label} · données réelles, robots et comptes internes exclus · {new Date().toLocaleString("fr-FR", { timeZone: "Europe/Paris" })}
          </p>
        </div>
        <PrintButton />
      </div>

      <nav className="flex flex-wrap gap-1.5 print:hidden" aria-label="Période">
        {PERIODS.map((p) => (
          <Link
            key={p.key}
            href={`/admin/evolution?p=${p.key}`}
            className={cn("rounded-full px-3 py-1.5 text-xs font-semibold ring-1 transition", p.key === period.key ? "bg-navy text-white ring-navy" : "bg-white text-slate-600 ring-slate-200 hover:ring-teal")}
          >
            {p.label}
          </Link>
        ))}
      </nav>

      {error && <p className="rounded-xl bg-rose-50 p-3 text-sm text-rose-800">Lecture des données impossible : {error.message}</p>}

      <div className="grid gap-4 lg:grid-cols-2 print:grid-cols-1">
        {SERIES.map((s) => {
          const values = rows.map((r) => (s.money ? Math.round(Number(r[s.key]) / 100) : Number(r[s.key])));
          const total = values.reduce((a, v) => a + v, 0);
          const { change, projection } = interpret(values, s.unit, step.label, s.money);
          return (
            <section key={s.key} className="break-inside-avoid rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200">
              <div className="flex items-baseline justify-between gap-2">
                <h2 className="font-heading text-lg font-bold text-navy">{s.title}</h2>
                <p className="font-heading text-xl font-extrabold" style={{ color: s.color }}>
                  {total.toLocaleString("fr-FR")}
                  {s.money ? " €" : ""}
                </p>
              </div>
              <p className="mb-2 text-xs text-slate-500">{s.help}</p>
              <Chart values={values} labels={labels} color={s.color} money={s.money} />
              <p className="mt-2 text-sm text-slate-700">{change}</p>
              {projection && <p className="mt-1 text-sm text-slate-500">{projection}</p>}
            </section>
          );
        })}
      </div>
    </div>
  );
}
