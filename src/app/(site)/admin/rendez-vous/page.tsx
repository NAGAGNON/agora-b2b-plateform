import { requireAdmin } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { fmtParis, kindLabel } from "@/lib/meetings";
import { MeetingForm } from "@/components/admin/meeting-form";

export const metadata = { title: "Rendez-vous" };
export const dynamic = "force-dynamic";
const nowMs = () => Date.now();

/** Rendez-vous visio avec les clients : l'administrateur choisit la personne, la date, l'heure et l'outil ; l'invitation part par e-mail. */
export default async function MeetingsPage() {
  await requireAdmin();
  const admin = createAdminClient();
  const [{ data: meetings }, { data: members }] = await Promise.all([
    admin.from("client_meetings").select("id, email, name, starts_at, duration_min, kind, link, topic, status, error").order("starts_at", { ascending: false }).limit(100),
    admin.from("users").select("email, full_name").eq("is_internal", false).eq("is_demo", false).order("created_at", { ascending: false }).limit(1000),
  ]);
  const now = nowMs();
  const upcoming = (meetings ?? []).filter((m) => new Date(m.starts_at).getTime() >= now - 3_600_000).reverse();
  const past = (meetings ?? []).filter((m) => new Date(m.starts_at).getTime() < now - 3_600_000);
  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-heading text-2xl font-bold text-navy">Rendez-vous clients</h1>
        <p className="text-sm text-slate-600">Choisissez le client, la date, l&apos;heure et l&apos;outil : il reçoit l&apos;invitation par e-mail, avec le bouton pour rejoindre et l&apos;ajout à son agenda.</p>
      </div>
      <MeetingForm members={(members ?? []).map((m) => ({ email: m.email, name: m.full_name }))} />
      <section>
        <h2 className="mb-2 font-heading text-lg font-bold text-navy">À venir ({upcoming.length})</h2>
        <MeetingList rows={upcoming} />
      </section>
      {past.length > 0 && (
        <section>
          <h2 className="mb-2 font-heading text-lg font-bold text-navy">Passés</h2>
          <MeetingList rows={past} />
        </section>
      )}
    </div>
  );
}

function MeetingList({ rows }: { rows: { id: string; email: string; name: string | null; starts_at: string; duration_min: number; kind: string; link: string | null; topic: string; status: string; error: string | null }[] }) {
  if (!rows.length) return <p className="rounded-2xl bg-white p-4 text-sm text-slate-500 ring-1 ring-slate-200">Aucun rendez-vous.</p>;
  return (
    <ul className="space-y-2">
      {rows.map((m) => (
        <li key={m.id} className="rounded-2xl bg-white p-4 ring-1 ring-slate-200">
          <p className="font-semibold text-navy">{fmtParis(new Date(m.starts_at))} · {m.duration_min} min · {kindLabel(m.kind)}</p>
          <p className="text-sm text-slate-700">{m.name ? `${m.name} · ` : ""}{m.email} — {m.topic}</p>
          {m.link && (m.link.startsWith("https://") ? <a href={m.link} target="_blank" rel="noopener noreferrer" className="text-sm font-semibold text-teal-800 hover:underline">Ouvrir la réunion</a> : <p className="text-sm text-slate-600">{m.link}</p>)}
          {m.status === "FAILED" && <p className="mt-1 text-sm text-rose-700">E-mail non envoyé : {m.error}</p>}
        </li>
      ))}
    </ul>
  );
}
