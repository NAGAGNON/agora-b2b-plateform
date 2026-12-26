import { PageSkeleton } from "@/components/ui/page-skeleton";

/**
 * Affiché dès le clic, le temps que la recherche réponde. Seulement sur cette liste, réservée aux membres :
 * posé sur tout le site, il cachait le contenu des pages publiques aux robots (la page arrivait vide, avec
 * « Chargement… », et son texte en bas, à faire apparaître par JavaScript).
 */
export default function Loading() {
  return (
    // Hauteur d'un écran : le pied de page reste hors de vue pendant le chargement (pas de « saut » de la page)
    <div className="container-page min-h-dvh py-8 sm:py-10">
      <PageSkeleton />
    </div>
  );
}
