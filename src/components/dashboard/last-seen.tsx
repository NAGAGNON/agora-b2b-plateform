import { cn } from "@/lib/cn";

/** Présence de l'interlocuteur dans la messagerie : point vert « En ligne » ou dernière connexion (jour et heure). */
export function LastSeen({ seen }: { seen: { online: boolean; label: string } | null }) {
  if (!seen) return null;
  return (
    <p className={cn("mt-0.5 flex items-center gap-1.5 text-xs", seen.online ? "font-semibold text-teal-700" : "text-slate-500")} data-testid="last-seen">
      <span aria-hidden className={cn("size-2 shrink-0 rounded-full", seen.online ? "bg-teal-500" : "bg-slate-300")} />
      {seen.label}
    </p>
  );
}
