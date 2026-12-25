"use client";

import { useState, useTransition } from "react";
import { Check, ChevronDown, Copy, ExternalLink, Phone, Search, X } from "lucide-react";
import { linkedinStep } from "@/app/actions/linkedin";
import { telHref } from "@/lib/campaign-returns-text";
import type { LinkedinItem, LinkedinStats } from "@/lib/linkedin-assist";

const STAGE_LABEL: Record<LinkedinItem["stage"], string> = {
  VISIT: "Visiter le profil",
  INVITE: "Inviter",
  WAITING: "Invitation acceptée ?",
  MESSAGE: "Envoyer le message",
  FOLLOWUP: "Dernière relance",
};
const SIGNAL: Record<LinkedinItem["signal"], string> = {
  replied: "Vous a répondu par e-mail",
  clicked: "A ouvert votre fiche",
  emailed: "A reçu votre e-mail",
};

/** Entreprises affichées avant « Voir les autres » */
const FIRST = 8;

/** LinkedIn du jour : LinkProB2B prépare tout, le client envoie depuis son compte en un clic puis coche. */
export function LinkedinToday({
  boostId,
  items,
  stats,
}: {
  boostId: string;
  items: LinkedinItem[];
  stats: LinkedinStats;
}) {
  const [hidden, setHidden] = useState<string[]>([]);
  const [all, setAll] = useState(false);
  const visible = items.filter((i) => !hidden.includes(i.recipientId));
  const shown = all ? visible : visible.slice(0, FIRST);
  return (
    <section
      className="rounded-3xl bg-white p-5 shadow-sm ring-1 ring-slate-200"
      aria-labelledby="linkedin"
      data-testid="linkedin-today"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2
          id="linkedin"
          className="font-heading text-lg font-extrabold text-navy"
        >
          À contacter aujourd&apos;hui
        </h2>
        <p className="text-sm text-slate-600">
          Invitations aujourd&apos;hui :{" "}
          <strong className="text-navy">{stats.invitesToday}</strong> /{" "}
          {stats.cap}
        </p>
      </div>
      <p className="mt-1 text-sm text-slate-600">
        Ces entreprises ont reçu votre e-mail. Le plus efficace&nbsp;: les
        appeler, quand leur numéro est affiché. Sinon, LinkedIn&nbsp;: visitez
        le profil, invitez le lendemain, puis envoyez un message court une fois
        l&apos;invitation acceptée. Un clic copie le message et ouvre
        LinkedIn&nbsp;: collez, envoyez, cochez.
      </p>
      <dl className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-5">
        {[
          ["Rendez-vous obtenus", stats.meetings],
          ["Invitations envoyées", stats.invited],
          ["Acceptées", stats.accepted],
          ["Messages envoyés", stats.messaged],
          ["Réponses", stats.replied],
        ].map(([k, v]) => (
          <div
            key={k as string}
            className="rounded-2xl bg-slate-50 p-3 ring-1 ring-slate-200"
          >
            <dt className="text-xs text-slate-500">{k}</dt>
            <dd className="font-heading text-xl font-extrabold text-navy">
              {v}
            </dd>
          </div>
        ))}
      </dl>
      {visible.length === 0 ? (
        <p className="mt-4 rounded-2xl bg-teal-50 p-4 text-sm font-semibold text-teal-800">
          Rien à faire sur LinkedIn pour aujourd&apos;hui. Revenez demain : de
          nouvelles entreprises vous attendront.
        </p>
      ) : (
        <ul className="mt-4 space-y-2">
          {shown.map((it, i) => (
            <Task
              key={it.recipientId}
              first={i === 0}
              boostId={boostId}
              item={it}
              onDone={() => setHidden((h) => [...h, it.recipientId])}
            />
          ))}
        </ul>
      )}
      {shown.length < visible.length && (
        <button
          type="button"
          onClick={() => setAll(true)}
          className="mt-3 w-full rounded-2xl bg-white px-4 py-3 text-sm font-semibold text-navy ring-1 ring-slate-300 transition hover:text-teal-700 hover:ring-teal"
        >
          Voir les {visible.length - shown.length} autres entreprises
        </button>
      )}
      <p className="mt-3 text-xs text-slate-500">
        LinkedIn interdit les envois automatiques : c&apos;est vous qui envoyez,
        depuis votre compte, ce qui protège votre profil. Une entreprise qui se
        désinscrit de nos e-mails disparaît aussi de cette liste.
      </p>
    </section>
  );
}

function Task({
  boostId,
  item,
  first,
  onDone,
}: {
  boostId: string;
  item: LinkedinItem;
  first: boolean;
  onDone: () => void;
}) {
  const [pending, start] = useTransition();
  // La première de la liste est dépliée ; les autres s'ouvrent d'un clic
  const [toggled, setToggled] = useState<boolean | null>(null);
  const open = toggled ?? first;
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [profile, setProfile] = useState(item.profileUrl ?? "");
  const [savedProfile, setSavedProfile] = useState(item.profileUrl);
  const target = savedProfile ?? item.searchPeopleUrl;

  const act = (action: Parameters<typeof linkedinStep>[0]["action"]) =>
    start(async () => {
      setError(null);
      const res = await linkedinStep({
        boostId,
        recipientId: item.recipientId,
        action,
      });
      if (res.ok) onDone();
      else setError(res.error);
    });
  const copyAndOpen = async () => {
    try {
      await navigator.clipboard.writeText(item.message);
      setCopied(true);
    } catch {
      setCopied(false);
    }
    window.open(target, "_blank", "noopener,noreferrer");
  };
  const saveProfile = () =>
    start(async () => {
      setError(null);
      const res = await linkedinStep({
        boostId,
        recipientId: item.recipientId,
        action: "profile",
        profileUrl: profile,
      });
      if (res.ok) setSavedProfile(profile.split("?")[0] || null);
      else setError(res.error);
    });

  const btn =
    "inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-sm font-semibold disabled:opacity-50";
  return (
    <li
      className="rounded-2xl px-4 py-3 ring-1 ring-slate-200"
      data-testid="linkedin-task"
    >
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={() => setToggled(!open)}
          aria-expanded={open}
          className="group flex min-w-0 flex-1 items-center gap-3 text-left"
        >
          <ChevronDown
            className={`size-5 shrink-0 text-slate-400 transition group-hover:text-teal-700 ${open ? "rotate-180" : ""}`}
            aria-hidden
          />
          <span className="min-w-0 flex-1">
            <span className="block font-semibold text-navy group-hover:underline">
              {item.company}
              {item.city ? (
                <span className="font-normal text-slate-500">
                  {" "}
                  · {item.city}
                </span>
              ) : null}
            </span>
            <span className="block text-xs text-slate-500">
              {SIGNAL[item.signal]}
              {item.contactName ? ` · Contact : ${item.contactName}` : ""}
            </span>
          </span>
          <span className="hidden shrink-0 rounded-full bg-[#0A66C2]/10 px-2.5 py-1 text-xs font-bold text-[#0A66C2] sm:block">
            {STAGE_LABEL[item.stage]}
          </span>
        </button>
        {!open && item.phone && (
          <a
            href={telHref(item.phone)}
            aria-label={`Appeler ${item.company}`}
            className="grid size-10 shrink-0 place-items-center rounded-xl bg-teal-700 text-white hover:bg-teal-800"
          >
            <Phone className="size-4" aria-hidden />
          </a>
        )}
      </div>

      {open && (
        <>
      {item.phone && (
        <div className="mt-3 rounded-xl bg-teal-50 p-3">
          <a
            href={telHref(item.phone)}
            className={`${btn} bg-teal-700 text-white hover:bg-teal-800`}
            data-testid="linkedin-call"
          >
            <Phone className="size-4" aria-hidden /> Appeler le {item.phone}
          </a>
          <p className="mt-2 text-sm leading-6 text-slate-700">
            À dire : « {item.callScript} »
          </p>
        </div>
      )}

      {!savedProfile && (
        <div className="mt-3 flex flex-wrap gap-2 text-sm">
          <span className="self-center text-slate-600">
            1. Trouvez la bonne personne :
          </span>
          <a
            href={item.searchWebUrl}
            target="_blank"
            rel="noopener noreferrer"
            className={`${btn} bg-white text-navy ring-1 ring-slate-300 hover:bg-slate-50`}
          >
            <Search className="size-4" aria-hidden /> Dirigeants
          </a>
          <a
            href={item.searchPeopleUrl}
            target="_blank"
            rel="noopener noreferrer"
            className={`${btn} bg-white text-navy ring-1 ring-slate-300 hover:bg-slate-50`}
          >
            <Search className="size-4" aria-hidden /> Personnes
          </a>
          <a
            href={item.searchCompanyUrl}
            target="_blank"
            rel="noopener noreferrer"
            className={`${btn} bg-white text-navy ring-1 ring-slate-300 hover:bg-slate-50`}
          >
            <Search className="size-4" aria-hidden /> Page entreprise
          </a>
          <div className="flex w-full gap-2">
            <input
              value={profile}
              onChange={(e) => setProfile(e.target.value)}
              placeholder="Collez ici le lien du profil (facultatif)"
              aria-label="Lien du profil LinkedIn"
              className="h-9 min-w-0 flex-1 rounded-xl border border-slate-300 px-3 text-sm"
            />
            <button
              type="button"
              onClick={saveProfile}
              disabled={pending || !profile.trim()}
              className={`${btn} bg-white text-navy ring-1 ring-slate-300`}
            >
              Enregistrer
            </button>
          </div>
        </div>
      )}

      {item.stage === "VISIT" ? (
        <p className="mt-3 text-sm text-slate-700">
          2. Ouvrez son profil et restez-y quelques secondes : la personne voit
          votre visite et associe votre nom à l&apos;e-mail reçu. Demain, nous
          vous proposerons l&apos;invitation.
        </p>
      ) : (
        <details className="mt-3" open={item.stage !== "WAITING"}>
          <summary className="cursor-pointer text-sm font-semibold text-navy">
            {item.stage === "WAITING"
              ? "Message d'invitation envoyé"
              : "2. Votre message, prêt à envoyer"}
          </summary>
          <p className="mt-2 rounded-xl bg-slate-50 p-3 text-sm leading-6 whitespace-pre-line text-slate-800">
            {item.message}
          </p>
        </details>
      )}

      <div className="mt-3 flex flex-wrap gap-2">
        {item.stage === "VISIT" && (
          <>
            {savedProfile && (
              <a
                href={savedProfile}
                target="_blank"
                rel="noopener noreferrer"
                className={`${btn} bg-[#0A66C2] text-white hover:bg-[#004182]`}
              >
                Ouvrir le profil{" "}
                <ExternalLink className="size-3.5" aria-hidden />
              </a>
            )}
            <button
              type="button"
              disabled={pending}
              onClick={() => act("visited")}
              className={`${btn} bg-navy text-white`}
            >
              <Check className="size-4" aria-hidden /> Profil visité
            </button>
            <button
              type="button"
              disabled={pending}
              onClick={() => act("connected")}
              className={`${btn} bg-white text-navy ring-1 ring-slate-300`}
            >
              Déjà en relation avec elle
            </button>
          </>
        )}
        {item.stage !== "WAITING" && item.stage !== "VISIT" && (
          <button
            type="button"
            onClick={copyAndOpen}
            className={`${btn} bg-[#0A66C2] text-white hover:bg-[#004182]`}
          >
            {copied ? (
              <Check className="size-4" aria-hidden />
            ) : (
              <Copy className="size-4" aria-hidden />
            )}
            {copied
              ? "Copié : collez-le dans LinkedIn"
              : savedProfile
                ? "Copier et ouvrir le profil"
                : "Copier et ouvrir LinkedIn"}
            <ExternalLink className="size-3.5" aria-hidden />
          </button>
        )}
        {item.stage === "INVITE" && (
          <button
            type="button"
            disabled={pending}
            onClick={() => act("invited")}
            className={`${btn} bg-navy text-white`}
          >
            <Check className="size-4" aria-hidden /> Invitation envoyée
          </button>
        )}
        {item.stage === "WAITING" && (
          <>
            <a
              href={target}
              target="_blank"
              rel="noopener noreferrer"
              className={`${btn} bg-white text-navy ring-1 ring-slate-300`}
            >
              Vérifier sur LinkedIn{" "}
              <ExternalLink className="size-3.5" aria-hidden />
            </a>
            <button
              type="button"
              disabled={pending}
              onClick={() => act("accepted")}
              className={`${btn} bg-navy text-white`}
            >
              Oui, acceptée
            </button>
            <button
              type="button"
              disabled={pending}
              onClick={() => act("not_yet")}
              className={`${btn} bg-white text-navy ring-1 ring-slate-300`}
            >
              Pas encore
            </button>
          </>
        )}
        {item.stage === "MESSAGE" && (
          <button
            type="button"
            disabled={pending}
            onClick={() => act("messaged")}
            className={`${btn} bg-navy text-white`}
          >
            <Check className="size-4" aria-hidden /> Message envoyé
          </button>
        )}
        {item.stage === "FOLLOWUP" && (
          <button
            type="button"
            disabled={pending}
            onClick={() => act("followed")}
            className={`${btn} bg-navy text-white`}
          >
            <Check className="size-4" aria-hidden /> Relance envoyée
          </button>
        )}
        {item.stage !== "INVITE" && item.stage !== "VISIT" && (
          <button
            type="button"
            disabled={pending}
            onClick={() => act("replied")}
            className={`${btn} bg-teal-700 text-white`}
          >
            Elle a répondu
          </button>
        )}
        <button
          type="button"
          disabled={pending}
          onClick={() => act("meeting")}
          className={`${btn} bg-white text-teal-700 ring-1 ring-teal-600`}
        >
          Rendez-vous obtenu
        </button>
        <button
          type="button"
          disabled={pending}
          onClick={() => act("skip")}
          className={`${btn} text-slate-500 hover:text-navy`}
        >
          <X className="size-4" aria-hidden /> Ignorer
        </button>
      </div>
      {error && (
        <p className="mt-2 text-sm text-rose-700" role="alert">
          {error}
        </p>
      )}
        </>
      )}
    </li>
  );
}
