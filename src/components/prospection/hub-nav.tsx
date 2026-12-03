import Link from "next/link";
import { BarChart3, Building2, Contact, Megaphone } from "lucide-react";
import { cn } from "@/lib/cn";

const TABS = [
  { key: "vue", href: "/dashboard/prospection", label: "Vue d'ensemble", icon: BarChart3 },
  { key: "campagnes", href: "/dashboard/visibilite", label: "Mes campagnes", icon: Megaphone },
  { key: "entreprises", href: "/dashboard/prospection/entreprises", label: "Entreprises contactées", icon: Building2 },
  { key: "contacts", href: "/dashboard/prospection/contacts", label: "Mes contacts", icon: Contact },
] as const;
export type HubTab = (typeof TABS)[number]["key"];

/** Navigation commune de l'espace Prospection : un seul endroit pour la visibilité, l'outreach et les contacts. */
export function HubNav({ active }: { active: HubTab }) {
  return (
    <div className="mb-6">
      <p className="mb-2 text-[11px] font-bold tracking-wider text-slate-500 uppercase">Prospection &amp; visibilité</p>
      <nav aria-label="Espace prospection" className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1">
        {TABS.map((t) => (
          <Link
            key={t.key}
            href={t.href}
            aria-current={active === t.key ? "page" : undefined}
            className={cn(
              "inline-flex shrink-0 items-center gap-2 rounded-2xl px-4 py-2.5 text-sm font-bold whitespace-nowrap ring-1 transition",
              active === t.key ? "bg-navy text-white shadow-lg ring-navy" : "bg-white text-navy ring-slate-200 hover:ring-teal",
            )}
          >
            <t.icon className="size-4" aria-hidden /> {t.label}
          </Link>
        ))}
      </nav>
    </div>
  );
}
