/** Rendez-vous visio avec un client (administration) : heure de Paris, liens « ajouter à l'agenda ». Fonctions pures, testées. */
export const MEETING_KINDS = [
  { key: "TEAMS", label: "Microsoft Teams" },
  { key: "GOOGLE_MEET", label: "Google Meet" },
  { key: "TELEPHONE", label: "Téléphone" },
] as const;
export type MeetingKind = (typeof MEETING_KINDS)[number]["key"];
export const kindLabel = (k: string) => MEETING_KINDS.find((x) => x.key === k)?.label ?? k;

/** « 2026-12-10 » + « 14:30 » (heure de Paris) → instant UTC, changement d'heure compris. */
export function parisToUtc(date: string, time: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time)) return null;
  const guess = new Date(`${date}T${time}:00Z`);
  if (Number.isNaN(guess.getTime())) return null;
  const offset = (d: Date) => {
    const p = Object.fromEntries(
      new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Paris", hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" })
        .formatToParts(d)
        .map((x) => [x.type, x.value]),
    );
    return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute) - d.getTime();
  };
  const first = new Date(guess.getTime() - offset(guess));
  return new Date(guess.getTime() - offset(first));
}

const stamp = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");

export function calendarLinks(m: { title: string; start: Date; minutes: number; details: string; location: string }) {
  const end = new Date(m.start.getTime() + m.minutes * 60_000);
  const g = new URLSearchParams({ action: "TEMPLATE", text: m.title, dates: `${stamp(m.start)}/${stamp(end)}`, details: m.details, location: m.location });
  const o = new URLSearchParams({ path: "/calendar/action/compose", rru: "addevent", subject: m.title, startdt: m.start.toISOString(), enddt: end.toISOString(), body: m.details, location: m.location });
  return { google: `https://calendar.google.com/calendar/render?${g}`, outlook: `https://outlook.office.com/calendar/0/deeplink/compose?${o}` };
}

export const fmtParis = (d: Date) =>
  d.toLocaleString("fr-FR", { timeZone: "Europe/Paris", weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });
