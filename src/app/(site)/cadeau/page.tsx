import Link from "next/link";
import { openChristmasGift } from "@/app/actions/gifts";
import { GiftBox } from "@/components/dashboard/gift-box";
import { requireCompany } from "@/lib/auth";
import { safeFirstName } from "@/lib/first-name";
import { formatEuros } from "@/lib/billing/plans";
import { christmasGift, GIFT_DISCOUNT } from "@/lib/gifts";
import { giftState } from "@/lib/gifts-dates";
import { PRIVATE_METADATA } from "@/lib/seo";
import { createAdminClient } from "@/lib/supabase/admin";
import { CAMPAIGN_GRID_HT } from "@/lib/visibility";

export const metadata = { ...PRIVATE_METADATA, title: "Votre cadeau" };

/** Lien de l'e-mail de Noël. Sans compte entreprise, la personne crée sa fiche puis revient ici. */
export default async function GiftPage() {
  const session = await requireCompany("/cadeau");
  const { company, role } = session.activeCompany;
  const admin = createAdminClient();
  const state = giftState("noel");
  // L'équipe voit la page avant l'ouverture ; pour les autres, elle s'ouvre le 25 décembre
  if (state !== "OPEN" && !(state === "SOON" && session.isStaff)) {
    const gift = state === "OVER" ? await christmasGift(admin, company.id) : null;
    if (!gift?.claimed)
      return (
        <div className="container-page max-w-2xl py-16 text-center" data-testid="gift-closed">
          <h1 className="text-3xl font-extrabold">{state === "SOON" ? "Un peu de patience, votre cadeau arrive" : "Ce cadeau n'est plus disponible"}</h1>
          <p className="mt-3 text-slate-600">{state === "SOON" ? "Il s'ouvre le 25 décembre." : "Il pouvait être ouvert jusqu'au 14 janvier 2027."}</p>
          <Link href="/dashboard" className="mt-6 inline-flex min-h-12 items-center rounded-xl bg-teal-700 px-6 font-bold text-white hover:bg-teal-800">
            Aller à mon tableau de bord
          </Link>
        </div>
      );
  }
  const [gift, { data: me }] = await Promise.all([christmasGift(admin, company.id), admin.from("greetings").select("first_name").eq("user_id", session.userId).eq("occasion", "noel-2026").maybeSingle()]);
  return (
    <div className="container-page max-w-5xl py-8 sm:py-12">
      <GiftBox
        company={company.name}
        firstName={me ? me.first_name : safeFirstName(session.profile.full_name)}
        mode={gift.mode}
        price={{ full: formatEuros(CAMPAIGN_GRID_HT[20][30]), reduced: formatEuros((CAMPAIGN_GRID_HT[20][30] * (100 - GIFT_DISCOUNT.percent)) / 100) }}
        who={gift.who}
        region={gift.region}
        claimed={gift.claimed}
        canClaim={role === "COMPANY_ADMIN"}
        missing={gift.missing}
        claim={openChristmasGift}
      />
    </div>
  );
}
