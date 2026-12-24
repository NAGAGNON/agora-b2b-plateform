import { Header } from "@/components/layout/header";
import { Footer } from "@/components/layout/footer";
import { DemoBanner } from "@/components/demo";
import { hasDemoData } from "@/lib/queries/platform";
import { AudienceTracker } from "@/components/audience";
import { JsonLd, organizationLd } from "@/components/json-ld";
import { GuidedAssistant } from "@/components/assistant/guided-assistant";
import { FloatingGuard } from "@/components/layout/floating-guard";
import { ApplicationPromptCard } from "@/components/applications/application-prompt";
import { ReturnPointTracker } from "@/components/applications/return-point";
import { Suspense } from "react";
import { RouteProgress } from "@/components/layout/route-progress";
import { getSession } from "@/lib/auth";
import { CampaignReturnsGate } from "@/components/visibility/campaign-returns-gate";

export default async function SiteLayout({ children }: { children: React.ReactNode }) {
  const [demo, session] = await Promise.all([hasDemoData(), getSession()]);
  return (
    <>
      <Suspense fallback={null}>
        <RouteProgress />
      </Suspense>
      {demo && <DemoBanner />}
      <Header />
      {session?.activeCompany && (
        <Suspense fallback={null}>
          <CampaignReturnsGate />
        </Suspense>
      )}
      <main id="contenu" className="flex-1">
        {children}
      </main>
      <Footer />
      <AudienceTracker />
      <GuidedAssistant />
      <FloatingGuard />
      {session?.activeCompany && <ApplicationPromptCard />}
      <Suspense fallback={null}>
        <ReturnPointTracker />
      </Suspense>
      <JsonLd data={organizationLd()} />
    </>
  );
}
