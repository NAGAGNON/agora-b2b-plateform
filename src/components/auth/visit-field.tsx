"use client";

import { useSyncExternalStore } from "react";

/** Inscription en première page : l'identifiant est créé juste après l'affichage, on le relit peu après. */
const reread = (onChange: () => void) => {
  const t = setTimeout(onChange, 1000);
  return () => clearTimeout(t);
};
function currentVisit(): string {
  try {
    const v = sessionStorage.getItem("lp-visite");
    return v && /^[0-9a-f-]{36}$/i.test(v) ? v : "";
  } catch {
    return "";
  }
}

/**
 * Identifiant de la visite en cours (mesure d'audience interne, sans cookie) joint à l'inscription :
 * permet de savoir d'où arrivent les inscrits (première page et provenance de la visite).
 * Valeur contrôlée : écrite directement dans le champ, elle était effacée par React dès que le formulaire
 * se mettait à jour (saisie du mot de passe), et les inscriptions par e-mail restaient sans provenance.
 */
export function VisitField() {
  const visit = useSyncExternalStore(reread, currentVisit, () => "");
  return <input type="hidden" name="visite" value={visit} readOnly />;
}
