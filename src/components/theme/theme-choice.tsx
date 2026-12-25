"use client";

import { useSyncExternalStore } from "react";
import { Monitor, Moon, Sun } from "lucide-react";
import { cn } from "@/lib/cn";
import { DEFAULT_THEME, THEME_EVENT, THEME_KEY, isThemeChoice, type ThemeChoice } from "@/lib/theme";

function read(): ThemeChoice {
  try {
    const v = localStorage.getItem(THEME_KEY);
    return isThemeChoice(v) ? v : DEFAULT_THEME;
  } catch {
    return DEFAULT_THEME;
  }
}

function subscribe(cb: () => void) {
  window.addEventListener(THEME_EVENT, cb);
  window.addEventListener("storage", cb);
  return () => {
    window.removeEventListener(THEME_EVENT, cb);
    window.removeEventListener("storage", cb);
  };
}

function choose(v: ThemeChoice) {
  try {
    localStorage.setItem(THEME_KEY, v);
  } catch {
    // Stockage refusé (navigation privée stricte) : le choix vaut pour cette page seulement
    document.documentElement.setAttribute("data-theme", v === "auto" ? (window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light") : v);
    return;
  }
  window.dispatchEvent(new Event(THEME_EVENT));
}

const OPTIONS: { value: ThemeChoice; label: string; Icon: typeof Sun }[] = [
  { value: "light", label: "Clair", Icon: Sun },
  { value: "dark", label: "Sombre", Icon: Moon },
  { value: "auto", label: "Auto", Icon: Monitor },
];

/** Choix du thème en trois boutons : clair, sombre, ou comme l'appareil. */
export function ThemeChoiceControl({ onDark = false, className }: { onDark?: boolean; className?: string }) {
  const current = useSyncExternalStore(subscribe, read, () => DEFAULT_THEME);
  return (
    <div role="group" aria-label="Thème du site" className={cn("inline-flex rounded-xl p-1", onDark ? "bg-white/10" : "bg-slate-100", className)}>
      {OPTIONS.map(({ value, label, Icon }) => {
        const on = current === value;
        return (
          <button
            key={value}
            type="button"
            aria-pressed={on}
            title={value === "auto" ? "Comme votre appareil" : undefined}
            onClick={() => choose(value)}
            className={cn(
              "inline-flex min-h-9 flex-1 items-center justify-center gap-1.5 rounded-lg px-3 text-sm font-semibold",
              on ? "bg-teal-700 text-white" : onDark ? "text-slate-300 hover:text-white" : "text-slate-600 hover:text-navy",
            )}
          >
            <Icon className="size-4" aria-hidden /> {label}
          </button>
        );
      })}
    </div>
  );
}

/** Bouton rapide de l'en-tête : passe du clair au sombre en un clic. */
export function ThemeButton({ className }: { className?: string }) {
  return (
    <button
      type="button"
      aria-label="Changer de thème, clair ou sombre"
      title="Clair ou sombre"
      onClick={() => choose(document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark")}
      className={cn("rounded-lg p-2 text-navy hover:bg-sky", className)}
    >
      <Moon className="theme-light size-5" aria-hidden />
      <Sun className="theme-dark size-5" aria-hidden />
    </button>
  );
}
