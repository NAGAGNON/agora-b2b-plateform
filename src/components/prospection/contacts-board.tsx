"use client";

import { useRef, useState, useTransition } from "react";
import Link from "next/link";
import { CalendarClock, Mail, Phone, Plus, Trash2, Upload } from "lucide-react";
import { cn } from "@/lib/cn";
import { CONTACT_STATUSES } from "@/lib/client-contacts";
import { addContact, deleteContact, importContacts, updateContact } from "@/app/actions/client-contacts";

export type ContactRow = { id: string; name: string | null; email: string | null; phone: string | null; organization: string | null; city: string | null; status: string; notes: string | null; next_action_on: string | null; updated_at: string };

const input = "w-full rounded-xl border-0 bg-white px-3 py-2 text-sm ring-1 ring-slate-200 focus:ring-2 focus:ring-teal focus:outline-none";

export function ContactsBoard({ rows, total, counts, status }: { rows: ContactRow[]; total: number; counts: Record<string, number>; status: string | null }) {
  const [adding, setAdding] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const file = useRef<HTMLInputElement>(null);

  const onImport = (f: File) =>
    start(async () => {
      const r = await importContacts(await f.text()).catch(() => ({ ok: false as const, error: "Connexion perdue. Réessayez." }));
      setMsg(r.ok ? { ok: true, text: r.message ?? "Import terminé." } : { ok: false, text: r.error });
      if (file.current) file.current.value = "";
    });

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
        {CONTACT_STATUSES.map((s) => (
          <Link
            key={s.key}
            href={status === s.key ? "/dashboard/prospection/contacts" : `/dashboard/prospection/contacts?statut=${s.key}`}
            className={cn("rounded-2xl bg-white p-3 ring-1 transition hover:ring-teal", status === s.key ? "ring-2 ring-navy" : "ring-slate-200")}
          >
            <p className="font-heading text-2xl font-extrabold text-navy">{counts[s.key] ?? 0}</p>
            <p className="text-xs font-semibold text-slate-600">{s.label}</p>
          </Link>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={() => setAdding((v) => !v)} className="inline-flex items-center gap-1.5 rounded-xl bg-navy px-4 py-2.5 text-sm font-semibold text-white transition hover:-translate-y-0.5" data-testid="contact-add-open">
          <Plus className="size-4" aria-hidden /> Ajouter un contact
        </button>
        <button type="button" onClick={() => file.current?.click()} disabled={pending} className="inline-flex items-center gap-1.5 rounded-xl bg-white px-4 py-2.5 text-sm font-semibold text-navy ring-1 ring-slate-300 transition hover:ring-teal disabled:opacity-60">
          <Upload className="size-4" aria-hidden /> {pending ? "Import en cours…" : "Importer un fichier (CSV)"}
        </button>
        <input ref={file} type="file" accept=".csv,text/csv" className="hidden" onChange={(e) => e.target.files?.[0] && onImport(e.target.files[0])} />
        <span className="text-xs text-slate-500">Depuis Excel : « Enregistrer sous » → CSV. Colonnes : Nom, E-mail, Téléphone, Entreprise, Ville.</span>
      </div>
      {msg && <p className={cn("rounded-xl p-3 text-sm", msg.ok ? "bg-teal-50 text-teal-900" : "bg-rose-50 text-rose-800")}>{msg.text}</p>}
      {adding && <AddForm onDone={(t) => { setMsg(t); if (t.ok) setAdding(false); }} />}

      {rows.length === 0 ? (
        <div className="rounded-2xl bg-white p-8 text-center ring-1 ring-slate-200">
          <p className="font-heading text-lg font-bold text-navy">{total ? "Aucun contact avec ce statut" : "Aucun contact pour l'instant"}</p>
          <p className="mt-1 text-sm text-slate-600">Ajoutez vos premiers contacts à la main ou importez votre fichier clients.</p>
        </div>
      ) : (
        <ul className="space-y-2">
          {rows.map((r) => (
            <ContactCard key={r.id} r={r} />
          ))}
        </ul>
      )}
    </div>
  );
}

function AddForm({ onDone }: { onDone: (m: { ok: boolean; text: string }) => void }) {
  const [pending, start] = useTransition();
  return (
    <form
      className="grid gap-2 rounded-2xl bg-slate-50 p-4 ring-1 ring-slate-200 sm:grid-cols-2"
      action={(fd) =>
        start(async () => {
          const r = await addContact({
            name: String(fd.get("name") ?? ""),
            email: String(fd.get("email") ?? ""),
            phone: String(fd.get("phone") ?? ""),
            organization: String(fd.get("organization") ?? ""),
            city: String(fd.get("city") ?? ""),
            notes: String(fd.get("notes") ?? ""),
          }).catch(() => ({ ok: false as const, error: "Connexion perdue. Réessayez." }));
          onDone(r.ok ? { ok: true, text: "Contact ajouté." } : { ok: false, text: r.error });
        })
      }
    >
      <input name="name" placeholder="Nom du contact" className={input} />
      <input name="organization" placeholder="Entreprise ou organisme" className={input} />
      <input name="email" type="email" placeholder="E-mail" className={input} />
      <input name="phone" placeholder="Téléphone" className={input} />
      <input name="city" placeholder="Ville" className={input} />
      <input name="notes" placeholder="Note (facultatif)" className={input} />
      <button type="submit" disabled={pending} className="rounded-xl bg-navy px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-60 sm:col-span-2" data-testid="contact-add-save">
        {pending ? "Enregistrement…" : "Enregistrer le contact"}
      </button>
    </form>
  );
}

function ContactCard({ r }: { r: ContactRow }) {
  const [notes, setNotes] = useState(r.notes ?? "");
  const [pending, start] = useTransition();
  const [open, setOpen] = useState(false);
  const save = (patch: Parameters<typeof updateContact>[1]) => start(async () => void (await updateContact(r.id, patch).catch(() => null)));
  const st = CONTACT_STATUSES.find((s) => s.key === r.status) ?? CONTACT_STATUSES[0];
  return (
    <li className={cn("rounded-2xl bg-white p-4 ring-1 ring-slate-200 transition", pending && "opacity-60")}>
      <div className="flex flex-wrap items-start gap-3">
        <button type="button" onClick={() => setOpen((v) => !v)} className="min-w-0 flex-1 text-left">
          <p className="font-semibold text-navy">{r.name || r.organization || r.email}</p>
          <p className="text-sm text-slate-600">{[r.name ? r.organization : null, r.city].filter(Boolean).join(" · ")}</p>
        </button>
        <select
          value={r.status}
          onChange={(e) => save({ status: e.target.value })}
          aria-label="Statut"
          className={cn("rounded-full border-0 px-3 py-1.5 text-xs font-semibold ring-1 ring-slate-200", st.tone)}
        >
          {CONTACT_STATUSES.map((s) => (
            <option key={s.key} value={s.key}>{s.label}</option>
          ))}
        </select>
      </div>
      <div className="mt-2 flex flex-wrap gap-3 text-sm">
        {r.email && <a href={`mailto:${r.email}`} className="inline-flex items-center gap-1 text-teal-800 hover:underline"><Mail className="size-3.5" aria-hidden />{r.email}</a>}
        {r.phone && <a href={`tel:${r.phone}`} className="inline-flex items-center gap-1 text-teal-800 hover:underline"><Phone className="size-3.5" aria-hidden />{r.phone}</a>}
        {r.next_action_on && <span className="inline-flex items-center gap-1 text-violet"><CalendarClock className="size-3.5" aria-hidden />À relancer le {new Date(r.next_action_on).toLocaleDateString("fr-FR")}</span>}
      </div>
      {open && (
        <div className="mt-3 space-y-2 border-t border-slate-100 pt-3">
          <textarea value={notes} onChange={(e) => setNotes(e.target.value)} onBlur={() => notes !== (r.notes ?? "") && save({ notes })} rows={3} placeholder="Notes : ce qui a été dit, ce qu'il attend…" className={input} />
          <div className="flex flex-wrap items-center gap-2">
            <label className="text-sm text-slate-600" htmlFor={`next-${r.id}`}>Prochaine action le</label>
            <input id={`next-${r.id}`} type="date" defaultValue={r.next_action_on ?? ""} onChange={(e) => save({ next_action_on: e.target.value || null })} className="rounded-lg border-0 px-2 py-1 text-sm ring-1 ring-slate-200" />
            <button
              type="button"
              onClick={() => window.confirm("Supprimer ce contact ?") && start(async () => void (await deleteContact(r.id).catch(() => null)))}
              className="ml-auto inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold text-rose-700 hover:bg-rose-50"
            >
              <Trash2 className="size-3.5" aria-hidden /> Supprimer
            </button>
          </div>
        </div>
      )}
    </li>
  );
}
