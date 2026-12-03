import { redirect } from "next/navigation";
import { requireSession } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { CONTACT_STATUSES } from "@/lib/client-contacts";
import { HubNav } from "@/components/prospection/hub-nav";
import { ContactsBoard, type ContactRow } from "@/components/prospection/contacts-board";

export const metadata = { title: "Mes contacts" };
export const dynamic = "force-dynamic";

/**
 * Outreach pour les clients, étape 1 : les contacts commerciaux de l'entreprise et leur suivi.
 * Gratuit, ouvert à tous les membres.
 */
export default async function ProspectionPage(props: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const session = await requireSession("/dashboard/prospection/contacts");
  if (!session.activeCompany) redirect("/onboarding");
  const sp = await props.searchParams;
  const status = typeof sp.statut === "string" && CONTACT_STATUSES.some((s) => s.key === sp.statut) ? sp.statut : null;
  const db = await createClient();
  const { data } = await db
    .from("client_contacts")
    .select("id, name, email, phone, organization, city, status, notes, next_action_on, updated_at")
    .eq("company_id", session.activeCompany.company.id)
    .order("updated_at", { ascending: false })
    .limit(2000);
  const rows = (data ?? []) as ContactRow[];
  const counts = Object.fromEntries(CONTACT_STATUSES.map((s) => [s.key, rows.filter((r) => r.status === s.key).length]));
  return (
    <div className="space-y-6">
      <HubNav active="contacts" />
      <div>
        <h1 className="font-heading text-3xl font-extrabold text-navy">Mes contacts</h1>
        <p className="mt-1 text-sm text-slate-600">Vos contacts commerciaux (ajoutés à la main, importés, ou suivis depuis vos campagnes), où en est chacun, et la prochaine action à faire.</p>
      </div>
      <ContactsBoard rows={status ? rows.filter((r) => r.status === status) : rows} total={rows.length} counts={counts} status={status} />
    </div>
  );
}
