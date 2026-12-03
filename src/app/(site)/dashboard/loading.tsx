import { PageSkeleton } from "@/components/ui/page-skeleton";

/** Hauteur réservée pendant le chargement : la page ne se « replie » pas, donc l'écran ne saute pas. */
export default function Loading() {
  return (
    <div className="min-h-[100svh]">
      <PageSkeleton />
    </div>
  );
}
