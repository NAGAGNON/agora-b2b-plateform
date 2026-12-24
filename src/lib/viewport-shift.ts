/** Mesures de la zone visible du téléphone (visualViewport), séparées du composant pour être testables. */
export type ViewportMeasure = { innerHeight: number; height: number; offsetTop: number; scale: number; editing: boolean };

/** Clavier ouvert : un champ est en cours de saisie et la zone visible est nettement plus basse que la fenêtre. */
export function keyboardOpen(m: ViewportMeasure): boolean {
  return m.editing && m.height * m.scale < m.innerHeight * 0.8;
}

/**
 * Décalage à rattraper, en pixels. Safari (iOS 26) garde parfois « offsetTop » après la fermeture du clavier :
 * les éléments fixés en bas restent alors suspendus au milieu de l'écran. Sans clavier ni zoom, ce décalage doit être nul.
 */
export function staleShift(m: ViewportMeasure): number {
  if (m.editing || Math.abs(m.scale - 1) > 0.02 || m.offsetTop <= 8) return 0;
  return Math.round(Math.min(m.offsetTop, m.innerHeight * 0.6));
}
