/**
 * Mémoire technique rempli par rubriques, comme les DC1/DC2 : la personne remplit, voit l'aperçu, télécharge
 * quand tout est rempli. Les rubriques suivent la structure habituelle d'un mémoire remis à un acheteur public.
 * Fonctions pures (testées).
 */
export type MemoirData = {
  intro: string;
  staffTotal: string;
  team: { role: string; missions: string; presence: string }[];
  equipment: { item: string; qty: string; use: string }[];
  steps: { step: string; detail: string }[];
  planning: { task: string; from: string; to: string }[];
  environment: string;
  safety: string;
  quality: string;
  /** Logos ajoutés depuis le formulaire (image réduite), pour la page de garde. */
  myLogo?: string;
  buyerLogo?: string;
  /** Version complète rédigée partie par partie (20 à 30 pages) ; remplace la version courte dans le PDF. */
  full?: string;
};

const DEFAULT_STEPS = ["Préparation et visite des lieux", "Installation et sécurisation", "Exécution des prestations", "Contrôles et réception"];

/**
 * Textes génériques de départ : jamais vides. Ils restent vrais pour toute entreprise (engagements de méthode,
 * sans chiffre ni nom inventé) ; ce qui est propre à l'entreprise est marqué « [À compléter : …] ».
 */
export const GENERIC = {
  team: [
    { role: "Responsable du marché", missions: "Interlocuteur unique de l'acheteur, organise et contrôle les prestations", presence: "Pendant toute la durée du marché" },
    { role: "Équipe d'intervention", missions: "Réalise les prestations selon le cahier des charges", presence: "[À compléter : jours et horaires de présence]" },
  ],
  equipment: [
    { item: "Véhicule d'intervention", qty: "[À compléter : nombre]", use: "Déplacements et transport du matériel" },
    { item: "Outillage et matériel adaptés à la prestation", qty: "[À compléter : liste]", use: "Exécution des prestations" },
    { item: "Équipements de protection individuelle", qty: "Pour chaque intervenant", use: "Sécurité des intervenants" },
  ],
  details: [
    "Avant de démarrer, nous rencontrons l'acheteur pour confirmer ses attentes, le calendrier et les contraintes du site. Si une visite est prévue, nous la réalisons pour repérer les accès et les points sensibles.",
    "Nous installons le matériel et sécurisons la zone d'intervention (balisage, protection des lieux et des personnes), en accord avec l'acheteur.",
    "Nous réalisons les prestations conformément au cahier des charges, en limitant la gêne pour les occupants. Le responsable du marché suit l'avancement et informe l'acheteur.",
    "Nous contrôlons le travail réalisé, corrigeons immédiatement les éventuels défauts, puis faisons la réception avec l'acheteur. Les lieux sont rendus propres.",
  ],
  environment:
    "- Tri des déchets produits par nos interventions et évacuation vers des filières adaptées.\n- Utilisation raisonnée de l'eau, de l'énergie et des produits, en privilégiant des produits respectueux de l'environnement quand c'est possible.\n- Déplacements regroupés pour limiter les trajets.\n- [À compléter : vos pratiques propres (produits labellisés, véhicules, recyclage…)]",
  safety:
    "- Chaque intervenant porte les équipements de protection adaptés à sa tâche.\n- La zone d'intervention est balisée et sécurisée pour protéger les occupants et le public.\n- Les consignes de sécurité du site sont transmises à toute l'équipe avant le démarrage.\n- [À compléter : formations et habilitations de votre équipe, s'il y en a]",
  quality:
    "- Un interlocuteur unique pour l'acheteur, joignable pendant toute la durée du marché.\n- Contrôle du travail à chaque étape et correction immédiate des défauts constatés.\n- Point régulier avec l'acheteur pour vérifier sa satisfaction.",
};

export function emptyMemoir(summary: string | null): MemoirData {
  return {
    intro: summary ?? "",
    staffTotal: "",
    team: GENERIC.team.map((t) => ({ ...t })),
    equipment: GENERIC.equipment.map((e) => ({ ...e })),
    steps: DEFAULT_STEPS.map((step, i) => ({ step, detail: GENERIC.details[i] })),
    planning: DEFAULT_STEPS.map((task) => ({ task, from: "", to: "" })),
    environment: GENERIC.environment,
    safety: GENERIC.safety,
    quality: GENERIC.quality,
  };
}

const f = (s: string) => s.trim();
const cell = (s: string) => f(s).replace(/\|/g, "/");

/** Texte du mémoire (format lu par la mise en page PDF : parties « 1. », sous-parties « 1.1 », tableaux « | a | b | »). */
export function memoirText(d: MemoirData, title: string): string {
  const team = d.team.filter((t) => f(t.role));
  const eq = d.equipment.filter((e) => f(e.item));
  const steps = d.steps.filter((s) => f(s.step));
  const plan = d.planning.filter((p) => f(p.task) && f(p.from) && f(p.to));
  const out: string[] = [`Mémoire technique : ${title}`];
  out.push("1. Compréhension du besoin", f(d.intro), "");
  out.push("2. Moyens humains affectés à la mission");
  if (f(d.staffTotal)) out.push(`L'équipe dédiée à ce marché compte ${f(d.staffTotal)}.`);
  out.push("2.1 Organisation et rôles", "| Rôle | Missions sur l'opération | Présence |", ...team.map((t) => `| ${cell(t.role)} | ${cell(t.missions)} | ${cell(t.presence)} |`), "");
  out.push("3. Moyens matériels affectés à la mission", "| Matériel | Quantité | Utilisation |", ...eq.map((e) => `| ${cell(e.item)} | ${cell(e.qty)} | ${cell(e.use)} |`), "");
  out.push("4. Méthodologie d'exécution");
  steps.forEach((s, i) => out.push(`4.${i + 1} ${f(s.step)}`, f(s.detail), ""));
  if (plan.length) out.push("5. Délais et planning", "| Étape | Semaines |", ...plan.map((p) => `| ${cell(p.task)} | ${cell(p.from)} à ${cell(p.to)} |`), "");
  const n = plan.length ? 6 : 5;
  out.push(`${n}. Mesures environnementales`, f(d.environment), "");
  out.push(`${n + 1}. Sécurité et prévention`, f(d.safety), "");
  if (f(d.quality)) out.push(`${n + 2}. Qualité et suivi`, f(d.quality), "");
  return out.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

/** Ce qui manque dans les rubriques. */
export function memoirDataMissing(d: MemoirData): string[] {
  const m: string[] = [];
  if (f(d.intro).length < 40) m.push("Compréhension du besoin : quelques phrases sur ce que veut l'acheteur");
  if (d.team.filter((t) => f(t.role) && f(t.missions)).length < 2) m.push("Moyens humains : au moins 2 personnes (rôle et missions)");
  if (!d.equipment.some((e) => f(e.item))) m.push("Moyens matériels : au moins 1 matériel");
  if (d.steps.filter((s) => f(s.step) && f(s.detail)).length < 2) m.push("Méthodologie : le détail d'au moins 2 étapes");
  if (d.planning.filter((p) => f(p.task) && /^\d+$/.test(f(p.from)) && /^\d+$/.test(f(p.to))).length < 2) m.push("Planning : semaine de début et de fin d'au moins 2 étapes");
  if (f(d.environment).length < 20) m.push("Mesures environnementales (tri des déchets, produits…)");
  if (f(d.safety).length < 20) m.push("Sécurité et prévention");
  return m;
}

const img = (x: unknown): x is string => typeof x === "string" && /^data:image\/(png|jpeg|webp);base64,/.test(x) && x.length < 120000;

/** Données lues depuis la base (forme non garantie) : complétées par les valeurs vides. */
export function readMemoir(raw: unknown, summary: string | null): MemoirData {
  const base = emptyMemoir(summary);
  if (!raw || typeof raw !== "object") return base;
  const r = raw as Partial<MemoirData>;
  const arr = <T,>(x: unknown, d: T[]): T[] => (Array.isArray(x) && x.length ? (x as T[]) : d);
  const str = (x: unknown, d: string) => (typeof x === "string" ? x : d);
  return {
    intro: str(r.intro, base.intro),
    staffTotal: str(r.staffTotal, ""),
    team: arr(r.team, base.team),
    equipment: arr(r.equipment, base.equipment),
    steps: arr(r.steps, base.steps),
    planning: arr(r.planning, base.planning),
    environment: str(r.environment, ""),
    safety: str(r.safety, ""),
    quality: str(r.quality, ""),
    ...(img(r.myLogo) ? { myLogo: r.myLogo } : {}),
    ...(img(r.buyerLogo) ? { buyerLogo: r.buyerLogo } : {}),
    ...(typeof r.full === "string" && r.full.trim() ? { full: r.full.slice(0, 200000) } : {}),
  };
}

type Suggestion = Partial<Pick<MemoirData, "intro" | "team" | "equipment" | "steps" | "planning" | "environment" | "safety" | "quality">>;
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const blankRows = <T extends Record<string, string>>(rows: T[], generic?: unknown) => same(rows, generic) || rows.every((r) => Object.values(r).every((v) => !v.trim()));

/**
 * Ajoute les propositions UNIQUEMENT là où la personne n'a encore rien écrit (jamais d'écrasement).
 * La première ligne de l'équipe reçoit le nom de la personne inscrite ; son poste est demandé s'il est inconnu.
 */
export function mergeSuggestion(d: MemoirData, s: Suggestion, me?: { name: string | null; role: string | null }): MemoirData {
  const out = { ...d };
  const text = (k: "environment" | "safety" | "quality") => {
    if ((!d[k].trim() || d[k] === GENERIC[k]) && s[k]?.trim()) out[k] = s[k]!.trim();
  };
  text("environment");
  text("safety");
  text("quality");
  if (s.intro?.trim() && !d.intro.trim()) out.intro = s.intro.trim();
  if (s.team?.length && blankRows(d.team, GENERIC.team)) out.team = s.team.map((t) => ({ ...t }));
  if (me?.name && !out.team.some((t) => t.role.includes(me.name!))) {
    const first = out.team[0] ?? { role: "", missions: "", presence: "" };
    const role = me.role?.trim() ? `${me.role.trim()} (${me.name})` : `${me.name} : [À compléter : votre poste, par exemple Gérant]`;
    out.team = [{ ...first, role, missions: first.missions || "Responsable du marché, interlocuteur de l'acheteur", presence: first.presence || "Pendant toute la durée du marché" }, ...out.team.slice(1)];
  }
  if (s.equipment?.length && blankRows(d.equipment, GENERIC.equipment)) out.equipment = s.equipment.map((e) => ({ ...e }));
  const defaultSteps = d.steps.every((x, i) => !x.detail.trim() || x.detail === GENERIC.details[i]);
  if (s.steps?.length && defaultSteps) {
    out.steps = s.steps.map((x) => ({ ...x }));
    if (d.planning.every((p) => !p.from.trim() && !p.to.trim())) out.planning = s.steps.map((x) => ({ task: x.step, from: "", to: "" }));
  }
  return out;
}

/** Nouveau mémoire : reprend l'équipe, le matériel et les textes du mémoire précédent de l'entreprise. */
export function withDefaults(d: MemoirData, raw: unknown): MemoirData {
  if (!raw || typeof raw !== "object") return d;
  const r = readMemoir(raw, null);
  return { ...d, team: r.team, equipment: r.equipment, environment: r.environment, safety: r.safety, quality: r.quality };
}
