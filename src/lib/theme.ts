/** Thème du site : clair, sombre, ou celui de l'appareil. Choix gardé sur l'appareil (aucun cookie). */
export type ThemeChoice = "light" | "dark" | "auto";
export const THEME_KEY = "lp-theme";
export const THEME_EVENT = "lp-theme";
export const DEFAULT_THEME: ThemeChoice = "light";

export const isThemeChoice = (v: unknown): v is ThemeChoice => v === "light" || v === "dark" || v === "auto";

/**
 * Exécuté avant le premier affichage : la page s'ouvre directement dans le bon thème, sans éclair blanc.
 * Suit ensuite les changements de l'appareil, des autres onglets et du bouton de thème.
 */
export const THEME_SCRIPT = `(function(){var d=document.documentElement,m=window.matchMedia("(prefers-color-scheme: dark)");function a(){var t="${DEFAULT_THEME}";try{t=localStorage.getItem("${THEME_KEY}")||t}catch(e){}d.setAttribute("data-theme",t==="dark"||(t==="auto"&&m.matches)?"dark":"light")}a();if(m.addEventListener)m.addEventListener("change",a);window.addEventListener("storage",a);window.addEventListener("${THEME_EVENT}",a)})()`;
