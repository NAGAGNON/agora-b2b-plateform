"use client";

import { useState, useTransition } from "react";
import { CalendarPlus } from "lucide-react";
import { MEETING_KINDS } from "@/lib/meetings";
import { scheduleMeeting } from "@/app/actions/meetings";

const input = "w-full rounded-xl border-0 bg-white px-3 py-2.5 text-sm ring-1 ring-slate-200 focus:ring-2 focus:ring-teal focus:outline-none";
const LINK_KEY = (k: string) => `lp-meeting-link-${k}`;
const read = (k: string) => {
  try {
    return typeof window === "undefined" ? "" : (window.localStorage.getItem(LINK_KEY(k)) ?? "");
  } catch {
    return "";
  }
};

export function MeetingForm({ members }: { members: { email: string; name: string }[] }) {
  const [kind, setKind] = useState<string>("TEAMS");
  const [link, setLink] = useState(() => read("TEAMS"));
  const [email, setEmail] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const member = members.find((m) => m.email.toLowerCase() === email.trim().toLowerCase());
  return (
    <form
      className="grid gap-3 rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200 sm:grid-cols-2"
      action={(fd) =>
        start(async () => {
          try {
            if (link) window.localStorage.setItem(LINK_KEY(kind), link);
          } catch {}
          const r = await scheduleMeeting({
            email: String(fd.get("email") ?? "").trim(),
            name: String(fd.get("name") ?? "") || member?.name,
            date: String(fd.get("date") ?? ""),
            time: String(fd.get("time") ?? ""),
            duration: Number(fd.get("duration") ?? 30),
            kind: kind as "TEAMS",
            link,
            topic: String(fd.get("topic") ?? ""),
            message: String(fd.get("message") ?? ""),
          }).catch(() => ({ ok: false as const, error: "Connexion perdue. Réessayez." }));
          setMsg(r.ok ? { ok: true, text: `Invitation envoyée à ${String(fd.get("email"))}.` } : { ok: false, text: r.error });
        })
      }
    >
      <label className="text-sm font-semibold text-slate-700 sm:col-span-2">
        Client (e-mail)
        <input name="email" type="email" required list="lp-members" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Tapez le nom ou l'e-mail du client" className={`${input} mt-1`} />
        <datalist id="lp-members">
          {members.map((m) => (
            <option key={m.email} value={m.email}>{m.name}</option>
          ))}
        </datalist>
        {member && <span className="mt-1 block text-xs font-normal text-teal-800">Membre LinkProB2B : {member.name}</span>}
      </label>
      <label className="text-sm font-semibold text-slate-700">
        Nom affiché (facultatif)
        <input name="name" placeholder={member?.name ?? "Prénom Nom"} className={`${input} mt-1`} />
      </label>
      <label className="text-sm font-semibold text-slate-700">
        Objet
        <input name="topic" required placeholder="Ex. : Présentation de LinkProB2B" className={`${input} mt-1`} />
      </label>
      <label className="text-sm font-semibold text-slate-700">
        Date
        <input name="date" type="date" required className={`${input} mt-1`} />
      </label>
      <div className="grid grid-cols-2 gap-2">
        <label className="text-sm font-semibold text-slate-700">
          Heure (Paris)
          <input name="time" type="time" required step={300} className={`${input} mt-1`} />
        </label>
        <label className="text-sm font-semibold text-slate-700">
          Durée
          <select name="duration" defaultValue="30" className={`${input} mt-1`}>
            {[15, 20, 30, 45, 60, 90].map((n) => (
              <option key={n} value={n}>{n} min</option>
            ))}
          </select>
        </label>
      </div>
      <fieldset className="sm:col-span-2">
        <legend className="text-sm font-semibold text-slate-700">Outil</legend>
        <div className="mt-1 flex flex-wrap gap-2">
          {MEETING_KINDS.map((k) => (
            <button
              key={k.key}
              type="button"
              onClick={() => {
                setKind(k.key);
                setLink(read(k.key));
              }}
              className={`rounded-full px-4 py-2 text-sm font-semibold ring-1 transition ${kind === k.key ? "bg-navy text-white ring-navy" : "bg-white text-slate-700 ring-slate-200 hover:ring-teal"}`}
            >
              {k.label}
            </button>
          ))}
        </div>
      </fieldset>
      <label className="text-sm font-semibold text-slate-700 sm:col-span-2">
        {kind === "TELEPHONE" ? "Numéro à appeler (facultatif)" : "Lien de la réunion"}
        <input value={link} onChange={(e) => setLink(e.target.value)} required={kind !== "TELEPHONE"} placeholder={kind === "TEAMS" ? "https://teams.microsoft.com/…" : kind === "GOOGLE_MEET" ? "https://meet.google.com/…" : "06 …"} className={`${input} mt-1`} />
        <span className="mt-1 block text-xs font-normal text-slate-500">
          {kind === "TEAMS" && "Dans Teams : Calendrier → « Réunion maintenant » ou « Nouvelle réunion » → copier le lien. Il est retenu pour la prochaine fois."}
          {kind === "GOOGLE_MEET" && "Sur meet.google.com : « Nouvelle réunion » → « Créer une réunion pour plus tard » → copier le lien. Il est retenu pour la prochaine fois."}
          {kind === "TELEPHONE" && "Laissez vide si c'est vous qui appelez."}
        </span>
      </label>
      <label className="text-sm font-semibold text-slate-700 sm:col-span-2">
        Message (facultatif)
        <textarea name="message" rows={3} placeholder="Ex. : Nous ferons le point sur vos premières candidatures." className={`${input} mt-1`} />
      </label>
      <button type="submit" disabled={pending} className="inline-flex items-center justify-center gap-2 rounded-xl bg-navy px-5 py-3 font-semibold text-white transition hover:-translate-y-0.5 disabled:opacity-60 sm:col-span-2" data-testid="meeting-send">
        <CalendarPlus className="size-4" aria-hidden /> {pending ? "Envoi…" : "Envoyer l'invitation"}
      </button>
      {msg && <p className={`rounded-xl p-3 text-sm sm:col-span-2 ${msg.ok ? "bg-teal-50 text-teal-900" : "bg-rose-50 text-rose-800"}`}>{msg.text}</p>}
    </form>
  );
}
