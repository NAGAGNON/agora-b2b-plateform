import Link from "next/link";
import { Camera, ImageIcon } from "lucide-react";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Rappel insistant tant que la fiche n'a ni photos de prestations ni logo : c'est ce que voient les entreprises
 * qui cliquent sur la présentation. Rien n'est affiché quand la fiche est complète.
 */
export async function ProfileReadiness({ companyId, hasLogo, context }: { companyId: string; hasLogo: boolean; context: "launch" | "campaign" }) {
  const { count } = await createAdminClient().from("company_photos").select("id", { count: "exact", head: true }).eq("company_id", companyId);
  const noPhotos = !count;
  if (!noPhotos && hasLogo) return null;
  const missing = [noPhotos && "des photos de vos prestations", !hasLogo && "votre logo"].filter(Boolean).join(" et ");
  return (
    <section className="rounded-2xl border-2 border-rose-300 bg-rose-50 p-5" data-testid="profile-readiness">
      <p className="flex items-start gap-2 font-heading text-lg font-bold text-navy">
        <Camera className="mt-1 size-5 shrink-0 text-rose-600" aria-hidden />
        <span>
          {context === "launch" ? "Avant de lancer : ajoutez " : "Pour avoir des retours : ajoutez "}
          {missing}
        </span>
      </p>
      <p className="mt-2 text-sm text-slate-700">
        Chaque entreprise qui clique sur votre présentation arrive sur votre fiche. <strong>C&apos;est elle que le client voit en premier.</strong> Une fiche sans
        {noPhotos ? " photos" : ""}
        {noPhotos && !hasLogo ? " ni" : ""}
        {!hasLogo ? " logo" : ""} inspire beaucoup moins confiance, et les entreprises repartent sans vous écrire.
      </p>
      <ul className="mt-3 list-disc space-y-1 pl-5 text-sm marker:text-rose-400 text-slate-700">
        {noPhotos && <li>Photos : réalisations, chantiers, avant / après, équipe au travail, véhicules, matériel (jusqu&apos;à 8, prises par vous).</li>}
        {!hasLogo && <li>Logo : celui de vos devis, factures ou de votre véhicule suffit.</li>}
      </ul>
      <div className="mt-4 flex flex-wrap gap-2">
        {noPhotos && (
          <Link href="/dashboard/entreprise#photos" className="inline-flex items-center gap-2 rounded-xl bg-navy px-4 py-2.5 text-sm font-bold text-white shadow-md hover:-translate-y-px">
            <Camera className="size-4" aria-hidden /> Ajouter mes photos
          </Link>
        )}
        {!hasLogo && (
          <Link href="/dashboard/entreprise" className="inline-flex items-center gap-2 rounded-xl bg-white px-4 py-2.5 text-sm font-bold text-navy ring-1 ring-slate-300 hover:bg-slate-50">
            <ImageIcon className="size-4" aria-hidden /> Ajouter mon logo
          </Link>
        )}
      </div>
      <p className="mt-3 text-xs text-slate-500">2 minutes suffisent. C&apos;est ce qui fait la différence entre une campagne qui reste sans réponse et une campagne qui rapporte des contacts.</p>
    </section>
  );
}
