import type { ReactNode } from "react";
import { ArrowDownRight, ArrowUpRight } from "lucide-react";
import { cn } from "@/lib/cn";

const nf = (n: number) => n.toLocaleString("fr-FR");
const shortDay = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString("fr-FR", { day: "numeric", month: "short" });

/** Évolution en % entre deux périodes (null si rien à comparer). */
export function delta(now: number, before: number): number | null {
  if (!before) return null;
  return Math.round(((now - before) / before) * 100);
}

const TONES = {
  teal: { icon: "bg-teal-50 text-teal-700", bar: "fill-teal-500", bg: "from-teal-50/70" },
  violet: { icon: "bg-violet-50 text-violet-700", bar: "fill-violet-500", bg: "from-violet-50/70" },
  sky: { icon: "bg-sky text-navy", bar: "fill-sky-500", bg: "from-sky-50/80" },
  rose: { icon: "bg-rose-50 text-rose-600", bar: "fill-rose-500", bg: "from-rose-50/70" },
} as const;

/** Carte chiffre clé : icône, valeur, évolution sur la période et petit histogramme des derniers jours. */
export function KpiCard({ icon, label, value, change, spark, tone, hint }: { icon: ReactNode; label: string; value: number; change: number | null; spark: number[]; tone: keyof typeof TONES; hint: string }) {
  const t = TONES[tone];
  const max = Math.max(1, ...spark);
  const w = 6, gap = 3, h = 40;
  return (
    <div className={cn("relative overflow-hidden rounded-3xl bg-gradient-to-br to-white p-5 shadow-sm ring-1 ring-slate-200", t.bg)}>
      <div className="flex items-center gap-2.5">
        <span className={cn("grid size-9 place-items-center rounded-xl [&_svg]:size-5", t.icon)} aria-hidden>{icon}</span>
        <p className="text-sm font-bold text-navy">{label}</p>
      </div>
      <div className="mt-3 flex items-end justify-between gap-2">
        <div>
          <p className="font-heading text-3xl font-extrabold whitespace-nowrap text-navy tabular-nums">{nf(value)}</p>
          {change === null ? (
            <p className="mt-1 text-xs text-slate-500">{hint}</p>
          ) : (
            <p className={cn("mt-1 inline-flex items-center gap-0.5 text-sm font-bold whitespace-nowrap", change >= 0 ? "text-emerald-600" : "text-rose-600")}>
              {change >= 0 ? <ArrowUpRight className="size-4" aria-hidden /> : <ArrowDownRight className="size-4" aria-hidden />}
              {change >= 0 ? "+" : ""}
              {change} %<span className="ml-1 font-normal text-slate-500">en 7 j.</span>
            </p>
          )}
        </div>
        <svg width={spark.length * (w + gap)} height={h} aria-hidden className="shrink-0">
          {spark.map((v, i) => {
            const bh = Math.max(3, (v / max) * h);
            return <rect key={i} x={i * (w + gap)} y={h - bh} width={w} height={bh} rx={3} className={t.bar} opacity={0.35 + (0.65 * (i + 1)) / spark.length} />;
          })}
        </svg>
      </div>
    </div>
  );
}

export type Series = { key: string; label: string; color: string; values: number[] };

/** Courbes de l'activité jour par jour (plusieurs séries sur un même axe), avec infobulle sur chaque point. */
export function ActivityChart({ days, series }: { days: string[]; series: Series[] }) {
  const W = 720, H = 260, L = 40, R = 12, T = 12, B = 30;
  const max = Math.max(4, ...series.flatMap((s) => s.values));
  const nice = Math.ceil(max / 4) * 4;
  const x = (i: number) => L + (i * (W - L - R)) / Math.max(1, days.length - 1);
  const y = (v: number) => T + (H - T - B) * (1 - v / nice);
  const ticks = [0, 1, 2, 3, 4].map((k) => (nice * k) / 4);
  const every = Math.max(1, Math.ceil(days.length / 6));
  return (
    <figure>
      <figcaption className="mb-3 flex flex-wrap gap-x-5 gap-y-1">
        {series.map((s) => (
          <span key={s.key} className="inline-flex items-center gap-1.5 text-sm text-slate-600">
            <span className="size-2.5 rounded-full" style={{ background: s.color }} aria-hidden />
            {s.label}
          </span>
        ))}
      </figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label="Évolution de votre prospection jour par jour">
        <defs>
          {series.map((s) => (
            <linearGradient key={s.key} id={`g-${s.key}`} x1="0" x2="0" y1="0" y2="1">
              <stop offset="0%" stopColor={s.color} stopOpacity={0.18} />
              <stop offset="100%" stopColor={s.color} stopOpacity={0} />
            </linearGradient>
          ))}
        </defs>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={L} x2={W - R} y1={y(t)} y2={y(t)} stroke="#e2e8f0" strokeDasharray={t ? "3 4" : undefined} />
            <text x={L - 8} y={y(t) + 4} textAnchor="end" className="fill-slate-400 text-[11px]">{nf(Math.round(t))}</text>
          </g>
        ))}
        {days.map((d, i) => (i % every === 0 || i === days.length - 1 ? <text key={d} x={x(i)} y={H - 8} textAnchor="middle" className="fill-slate-400 text-[11px]">{shortDay(d)}</text> : null))}
        {series.map((s, si) => {
          const pts = s.values.map((v, i) => `${x(i)},${y(v)}`).join(" ");
          return (
            <g key={s.key}>
              {si === 0 && <polygon points={`${x(0)},${y(0)} ${pts} ${x(days.length - 1)},${y(0)}`} fill={`url(#g-${s.key})`} />}
              <polyline points={pts} fill="none" stroke={s.color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
              {s.values.map((v, i) => (
                <circle key={i} cx={x(i)} cy={y(v)} r={3.5} fill="#fff" stroke={s.color} strokeWidth={2}>
                  <title>{`${shortDay(days[i])} · ${s.label} : ${nf(v)}`}</title>
                </circle>
              ))}
            </g>
          );
        })}
      </svg>
    </figure>
  );
}

/** Entonnoir : de l'envoi jusqu'au message reçu, avec le taux à chaque étape. */
export function Funnel({ steps }: { steps: { label: string; value: number; color: string }[] }) {
  const top = Math.max(1, steps[0]?.value ?? 1);
  return (
    <ol className="space-y-3">
      {steps.map((s, i) => {
        const pct = Math.round((s.value / top) * 100);
        return (
          <li key={s.label}>
            <div className="mb-1 flex items-baseline justify-between gap-2 text-sm">
              <span className="font-semibold text-navy">{s.label}</span>
              <span className="tabular-nums text-slate-600">
                <b className="text-navy">{nf(s.value)}</b>
                {i > 0 && <span className="ml-1 text-xs">({pct} %)</span>}
              </span>
            </div>
            <div className="h-3 overflow-hidden rounded-full bg-slate-100">
              <div className="h-full rounded-full" style={{ width: `${Math.max(s.value ? 3 : 0, pct)}%`, background: s.color }} />
            </div>
          </li>
        );
      })}
    </ol>
  );
}
