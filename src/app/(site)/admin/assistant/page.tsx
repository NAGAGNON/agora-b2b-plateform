import { requireAdmin } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { formatDateTime } from "@/lib/format";
import { ASSISTANT_COMPANY_ID } from "@/lib/support-assistant";
import { assistantSharePhone, assistantTeamReply } from "@/app/actions/support-assistant";

export const metadata = { title: "Assistant" };
export const dynamic = "force-dynamic";

const nowMs = () => Date.now();

const KIND: Record<string, string> = { nudge: "Relance", reply: "Réponse", escalate: "Transmis à l'équipe", phone: "Numéro envoyé" };

/** Suivi de l'assistant : relances envoyées, conversations, demandes transmises (avec réponse et envoi du numéro). */
export default async function AssistantAdminPage() {
  await requireAdmin();
  const db = createAdminClient();
  const since = new Date(nowMs() - 30 * 86_400_000).toISOString();
  const [{ data: convs }, { data: logs }, { data: phoneSetting }] = await Promise.all([
    db.from("conversations").select("id, last_message_at, supplier:companies!conversations_supplier_company_id_fkey(name)").eq("buyer_company_id", ASSISTANT_COMPANY_ID).order("last_message_at", { ascending: false }).limit(50),
    db.from("assistant_log").select("kind, reason, conversation_id, created_at").gte("created_at", since).order("created_at", { ascending: false }).limit(500),
    db.from("platform_settings").select("value").eq("key", "private.assistant_phone").maybeSingle(),
  ]);
  const phone = ((phoneSetting?.value ?? {}) as { phone?: string }).phone ?? "";
  const ids = (convs ?? []).map((c) => c.id);
  const { data: msgs } = ids.length
    ? await db.from("messages").select("conversation_id, sender_company_id, body, created_at").in("conversation_id", ids).order("created_at", { ascending: false }).limit(600)
    : { data: [] };
  const byConv = new Map<string, NonNullable<typeof msgs>>();
  for (const m of msgs ?? []) byConv.set(m.conversation_id, [...(byConv.get(m.conversation_id) ?? []), m]);
  const count = (k: string) => (logs ?? []).filter((l) => l.kind === k).length;
  const escalated = new Set((logs ?? []).filter((l) => l.kind === "escalate").map((l) => l.conversation_id));

  return (
    <div className="space-y-6" data-testid="assistant-admin">
      <div>
        <h1 className="text-2xl font-bold text-navy">Assistant LinkPro</h1>
        <p className="text-sm text-slate-600">
          Conversation séparée de celle de l&apos;équipe. Relance au plus une fois par semaine une personne connectée et bloquée, répond aux questions et vous transmet ce qu&apos;il ne sait pas (e-mail). 30 derniers jours.
        </p>
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {(["nudge", "reply", "escalate", "phone"] as const).map((k) => (
          <div key={k} className="rounded-xl bg-white p-4 shadow-sm ring-1 ring-slate-200">
            <p className="text-2xl font-bold text-navy">{count(k)}</p>
            <p className="text-xs text-slate-500">{KIND[k]}</p>
          </div>
        ))}
      </div>
      {!convs?.length && <p className="text-sm text-slate-500">Aucune conversation pour l&apos;instant.</p>}
      <ul className="space-y-4">
        {(convs ?? []).map((c) => {
          const list = (byConv.get(c.id) ?? []).slice(0, 8).reverse();
          const name = (c.supplier as unknown as { name: string } | null)?.name ?? "?";
          return (
            <li key={c.id} id={c.id} className="rounded-xl bg-white p-4 shadow-sm ring-1 ring-slate-200">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-semibold text-navy">
                  {name}
                  {escalated.has(c.id) && <span className="ml-2 rounded-full bg-red-50 px-2 py-0.5 text-xs font-semibold text-red-700">Transmis à l&apos;équipe</span>}
                </p>
                <p className="text-xs text-slate-500">{formatDateTime(c.last_message_at)}</p>
              </div>
              <ol className="mt-3 space-y-2">
                {list.map((m, i) => (
                  <li key={i} className={m.sender_company_id === ASSISTANT_COMPANY_ID ? "rounded-lg bg-slate-50 p-2 text-sm text-slate-700" : "rounded-lg bg-sky-50 p-2 text-sm text-navy"}>
                    <span className="text-xs font-semibold">{m.sender_company_id === ASSISTANT_COMPANY_ID ? "Assistant / équipe" : name}</span> · <span className="text-xs text-slate-500">{formatDateTime(m.created_at)}</span>
                    <p className="whitespace-pre-line">{m.body}</p>
                  </li>
                ))}
              </ol>
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <form action={assistantTeamReply} className="flex gap-2">
                  <input type="hidden" name="conversationId" value={c.id} />
                  <input name="body" required minLength={2} placeholder="Répondre vous-même…" className="min-w-0 flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm" />
                  <button className="rounded-lg bg-navy px-3 py-2 text-sm font-semibold text-white">Envoyer</button>
                </form>
                <form action={assistantSharePhone} className="flex gap-2">
                  <input type="hidden" name="conversationId" value={c.id} />
                  <input name="phone" required defaultValue={phone} placeholder="Votre numéro" className="min-w-0 flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm" />
                  <button className="rounded-lg border border-navy px-3 py-2 text-sm font-semibold text-navy">Envoyer mon numéro</button>
                </form>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
