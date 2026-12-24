import Link from "next/link";
import { notFound } from "next/navigation";
import {
  ArrowLeft,
  Download,
  Handshake,
  Mail,
  Eye,
  MessageSquare,
  Phone,
  Users,
} from "lucide-react";
import { requireCompany } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  BOOST_STATUS_LABEL,
  totalPresentations,
  type Daily,
  type Duration,
} from "@/lib/visibility";
import { campaignReport, nothingReason } from "@/lib/visibility-report";
import { PresentedByDay } from "@/components/visibility/presented-by-day";
import { LiveRefresh } from "@/components/visibility/live-refresh";
import { ProfileReadiness } from "@/components/visibility/profile-readiness";
import { cn } from "@/lib/cn";
import { presentationPreview, type PresentedCompany } from "@/lib/outreach/data";
import { EditEmailForm } from "@/components/dashboard/boost-actions";
import { LinkedinToday } from "@/components/visibility/linkedin-today";
import { MeetingButton } from "@/components/visibility/meeting-button";
import { linkedinQueue } from "@/lib/linkedin-assist";
import { siteUrl } from "@/lib/seo";

export const metadata = { title: "Suivi de ma campagne" };
export const dynamic = "force-dynamic";

const DAY = 86_400_000;
const nowMs = () => Date.now();

/** Suivi d'une campagne pour l'entreprise : à qui elle a été présentée, jour par jour, et les retours. */
export default async function MyCampaignPage(
  props: PageProps<"/dashboard/visibilite/[id]">,
) {
  const { id } = await props.params;
  const sp = await props.searchParams;
  const session = await requireCompany(`/dashboard/visibilite/${id}`);
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  // Lecture avec les droits de l'entreprise : une autre entreprise ne voit jamais cette campagne
  const { data: b } = await (await createClient())
    .from("visibility_boosts")
    .select("*")
    .eq("id", id)
    .eq("company_id", session.activeCompany.company.id)
    .maybeSingle();
  if (!b) notFound();
  const report = await campaignReport(createAdminClient(), b);
  // Aperçu des e-mails tels qu'ils partent, adressés à une entreprise réellement contactée (demande de RC Services)
  const admin = createAdminClient();
  const { data: oc } = await admin.from("outreach_campaigns").select("id, intro_template").eq("kind", "BOOST").eq("boost_id", b.id).maybeSingle();
  const { data: sampleRec } = oc
    ? await admin.from("outreach_recipients").select("prospect_id").eq("campaign_id", oc.id).not("sent_at", "is", null).order("sent_at", { ascending: false }).limit(1).maybeSingle()
    : { data: null };
  const { data: sample } = sampleRec ? await admin.from("outreach_prospects").select("name, city").eq("id", sampleRec.prospect_id).maybeSingle() : { data: null };
  // « Modifier mon e-mail » : administrateur de l'entreprise, campagne en cours
  const canEdit = session.activeCompany.role === "COMPANY_ADMIN" && (b.status === "ACTIVE" || b.status === "PENDING");
  let presented: Partial<PresentedCompany> = {};
  try {
    presented = oc?.intro_template ? (JSON.parse(oc.intro_template) as PresentedCompany) : {};
  } catch {
    presented = {};
  }
  // LinkedIn assisté : tâches du jour (campagne en cours uniquement)
  const linkedin =
    b.status === "ACTIVE"
      ? await linkedinQueue(admin, b.id, oc?.id ?? null, {
          person: presented.person ?? null,
          company: session.activeCompany.company.name,
          activity: presented.activities?.[0] ?? null,
          city: presented.city ?? null,
          headline: presented.headline ?? null,
          points: presented.points ?? [],
          offer: presented.freebie ?? null,
          slug: presented.slug ?? null,
          siteUrl: siteUrl(),
        })
      : null;
  const previews = oc?.intro_template ? presentationPreview(oc.intro_template, sample ?? { name: "Entreprise Exemple", city: null }) : [];
  // Entreprises à contacter (multicanal) : celles qui ont répondu d'abord, puis celles qui ont ouvert la fiche
  const replied = (report.replies ?? []).map((r) => ({ ...r, replied: true }));
  const contacts = [
    ...replied,
    ...report.followUps
      .filter((f) => !replied.some((r) => r.email === f.email))
      .map((f) => ({ ...f, replied: false })),
  ];

  const now = nowMs();
  const planned =
    b.daily_presentations > 0
      ? totalPresentations(
          b.daily_presentations as Daily,
          b.duration_days as Duration,
        )
      : 0;
  const done = report.presented.length;
  const pct = planned ? Math.min(100, Math.round((done / planned) * 100)) : 0;
  const dayN = b.starts_at
    ? Math.min(
        b.duration_days,
        Math.floor((now - new Date(b.starts_at).getTime()) / DAY) + 1,
      )
    : 0;
  const waiting =
    b.ad_title && b.ad_status !== "APPROVED" ? nothingReason(b) : null;

  return (
    <div
      className="mx-auto flex max-w-3xl flex-col gap-6"
      data-testid="my-campaign"
    >
      <Link
        href="/dashboard/visibilite"
        className="inline-flex items-center gap-1.5 text-sm font-semibold text-teal-700 hover:underline"
      >
        <ArrowLeft className="size-4" aria-hidden /> Mes campagnes
      </Link>

      <header className="plan-in rounded-3xl bg-gradient-to-br from-navy to-navy-900 p-6 text-white shadow-lg">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="flex items-center gap-3 text-xs font-bold tracking-wide text-teal-400 uppercase">
            Campagne de visibilité {b.status === "ACTIVE" && <LiveRefresh />}
          </p>
          <span
            className={cn(
              "rounded-full px-3 py-1 text-xs font-bold",
              b.status === "ACTIVE"
                ? "bg-teal text-navy"
                : "bg-white/15 text-white",
            )}
          >
            {BOOST_STATUS_LABEL[b.status] ?? b.status}
          </span>
        </div>
        <h1 className="mt-2 font-heading text-2xl font-extrabold text-white">
          {session.activeCompany.company.name}
        </h1>
        {b.starts_at && b.status === "ACTIVE" && (
          <p className="mt-1 text-sm text-slate-300">
            Jour {dayN} sur {b.duration_days}
            {b.daily_presentations > 0
              ? ` · ${b.daily_presentations} entreprises par jour`
              : ""}
          </p>
        )}
        {planned > 0 && (
          <div className="mt-4">
            <div className="h-2.5 overflow-hidden rounded-full bg-white/15">
              <div
                className="h-full rounded-full bg-gradient-to-r from-teal to-electric transition-[width] duration-700"
                style={{ width: `${Math.max(pct, done ? 3 : 0)}%` }}
              />
            </div>
            <p className="mt-1.5 text-xs text-slate-300">
              {done} présentation{done > 1 ? "s" : ""} sur {planned} prévues
            </p>
          </div>
        )}
        {waiting && (
          <p className="mt-4 rounded-xl bg-white/10 px-3 py-2 text-sm">
            {waiting}
          </p>
        )}
      </header>

      {b.status === "ACTIVE" && (
        <ProfileReadiness
          companyId={session.activeCompany.company.id}
          hasLogo={!!session.activeCompany.company.logo_path}
          context="campaign"
        />
      )}

      <section
        className="grid grid-cols-2 gap-3 sm:grid-cols-4"
        aria-label="Vos retours"
      >
        {[
          { icon: Users, label: "Entreprises présentées", value: done },
          { icon: Eye, label: "Ont ouvert votre fiche", value: report.clicked },
          {
            icon: Handshake,
            label: "Demandent une mise en relation",
            value: report.introductions,
          },
          {
            icon: MessageSquare,
            label: "Vous ont écrit",
            value: report.messages,
          },
        ].map(({ icon: Icon, label, value }, i) => (
          <div
            key={label}
            className="plan-in rounded-2xl bg-white p-4 text-center shadow-sm ring-1 ring-slate-200"
            style={{ animationDelay: `${80 + i * 60}ms` }}
          >
            <Icon className="mx-auto size-5 text-teal-700" aria-hidden />
            <p className="mt-1 font-heading text-3xl font-extrabold text-navy tabular-nums">
              {value}
            </p>
            <p className="mt-0.5 text-xs font-semibold text-slate-500">
              {label}
            </p>
          </div>
        ))}
      </section>
      {report.messages > 0 && (
        <Link
          href="/dashboard/messages"
          className="-mt-2 inline-flex items-center gap-1.5 self-start text-sm font-semibold text-teal-700 hover:underline"
        >
          <MessageSquare className="size-4" aria-hidden /> Lire mes messages
        </Link>
      )}

      {(report.followUps.length > 0 || (report.replies ?? []).length > 0) && (
        <section
          className="rounded-3xl border-2 border-rose-300 bg-rose-50 p-5"
          aria-labelledby="relancer"
          data-testid="campaign-follow-ups"
        >
          <h2
            id="relancer"
            className="flex items-center gap-2 font-heading text-lg font-extrabold text-navy"
          >
            <span className="relative flex size-3">
              <span className="absolute inline-flex size-full animate-ping rounded-full bg-rose-400 opacity-75" />
              <span className="relative inline-flex size-3 rounded-full bg-rose-500" />
            </span>
            À contacter : {contacts.length} entreprise
            {contacts.length > 1 ? "s" : ""}
          </h2>
          <p className="mt-1 text-sm text-slate-700">
            Ces entreprises ont répondu ou ont ouvert votre fiche. Contactez-les
            par plusieurs moyens : un e-mail court, une invitation sur LinkedIn,
            puis un appel (le numéro figure souvent sur leur site).
          </p>
          <ul className="mt-3 divide-y divide-rose-200">
            {contacts.map((f) => (
              <li
                key={f.email}
                className="flex flex-wrap items-center justify-between gap-2 py-2.5"
              >
                <div className="min-w-0">
                  <p className="font-semibold text-navy">
                    {f.name}
                    {f.city ? (
                      <span className="font-normal text-slate-500">
                        {" "}
                        · {f.city}
                      </span>
                    ) : null}
                  </p>
                  <p className="text-xs text-slate-500">
                    {f.replied ? "Vous a répondu le" : "A vu votre fiche le"}{" "}
                    {new Date(f.viewedAt).toLocaleDateString("fr-FR", {
                      day: "numeric",
                      month: "long",
                      timeZone: "Europe/Paris",
                    })}{" "}
                    · <span className="break-all">{f.email}</span>
                  </p>
                  {(f.activity || (f.awards ?? 0) > 0) && (
                    <p className="mt-0.5 text-xs text-slate-600" data-testid="contact-context">
                      {f.activity ? <span>{f.activity}</span> : null}
                      {f.activity && (f.awards ?? 0) > 0 ? " · " : null}
                      {(f.awards ?? 0) > 0 ? (
                        <strong className="font-semibold text-teal-700">
                          {f.awards} marché{(f.awards ?? 0) > 1 ? "s" : ""} public{(f.awards ?? 0) > 1 ? "s" : ""} gagné{(f.awards ?? 0) > 1 ? "s" : ""}
                        </strong>
                      ) : null}
                    </p>
                  )}
                </div>
                <div className="flex flex-wrap gap-2">
                  <a
                    href={`mailto:${f.email}?subject=${encodeURIComponent(`${session.activeCompany.company.name} : suite à la présentation sur LinkProB2B`)}`}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-navy px-3 py-2 text-sm font-semibold text-white hover:bg-navy-900"
                  >
                    <Mail className="size-4" aria-hidden /> E-mail
                  </a>
                  <a
                    href={`https://www.linkedin.com/search/results/companies/?keywords=${encodeURIComponent(f.name)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center rounded-xl bg-white px-3 py-2 text-sm font-semibold text-navy ring-1 ring-slate-300 hover:bg-slate-50"
                  >
                    LinkedIn
                  </a>
                  {f.website ? (
                    <a
                      href={
                        /^https?:\/\//.test(f.website)
                          ? f.website
                          : `https://${f.website}`
                      }
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center rounded-xl bg-white px-3 py-2 text-sm font-semibold text-navy ring-1 ring-slate-300 hover:bg-slate-50"
                    >
                      Site et téléphone
                    </a>
                  ) : null}
                  {f.phone ? (
                    <a
                      href={`tel:${f.phone.replace(/[^\d+]/g, "")}`}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 px-3 py-2 text-sm font-semibold text-white hover:bg-teal-700"
                    >
                      <Phone className="size-4" aria-hidden /> Appeler
                    </a>
                  ) : null}
                  <MeetingButton boostId={b.id} email={f.email} done={f.meeting} />
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      {report.funnel && report.funnel.contacted > 0 && (
        <section className="rounded-3xl bg-white p-5 shadow-sm ring-1 ring-slate-200" aria-labelledby="entonnoir" data-testid="campaign-funnel">
          <h2 id="entonnoir" className="font-heading text-lg font-extrabold text-navy">
            Le parcours de vos prospects
          </h2>
          <ol className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-6">
            {(
              [
                ["Contactées", report.funnel.contacted],
                ["E-mail reçu", report.funnel.delivered],
                ["Ont ouvert votre fiche", report.funnel.clicked],
                ["Vous ont répondu", report.funnel.replied],
                ["Mises en relation", report.funnel.introductions],
                ["Rendez-vous", report.funnel.meetings],
              ] as const
            ).map(([label, n], i) => (
              <li key={label} className="rounded-2xl bg-slate-50 p-3 ring-1 ring-slate-200">
                <p className="font-heading text-2xl font-extrabold text-navy">{n}</p>
                <p className="text-xs text-slate-600">{label}</p>
                {i > 0 && report.funnel!.contacted > 0 ? (
                  <p className="text-[11px] text-slate-500">{Math.round((n / report.funnel!.contacted) * 1000) / 10} % des contactées</p>
                ) : null}
              </li>
            ))}
          </ol>
          <p className="mt-2 text-xs text-slate-500">Une ouverture d&apos;e-mail n&apos;est jamais comptée : seules les actions réelles le sont. Marquez vos rendez-vous avec le bouton « Rendez-vous obtenu ».</p>
        </section>
      )}

      {linkedin && <LinkedinToday boostId={b.id} items={linkedin.items} stats={linkedin.stats} />}

      {previews.length > 0 && (
        <section className="rounded-3xl bg-white p-5 shadow-sm ring-1 ring-slate-200" aria-labelledby="emails" data-testid="campaign-preview">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 id="emails" className="font-heading text-lg font-extrabold text-navy">
              Vos e-mails, tels qu&apos;ils partent
            </h2>
            <a
              href={`/api/visibilite/${b.id}/export`}
              className="inline-flex items-center gap-1.5 rounded-xl bg-navy px-3 py-2 text-sm font-semibold text-white hover:bg-navy-900"
              data-testid="campaign-export"
            >
              <Download className="size-4" aria-hidden /> Exporter les entreprises contactées (Excel)
            </a>
          </div>
          <p className="mt-1 text-sm text-slate-600">
            Exemple adressé à {sample?.name ? "une entreprise réellement contactée" : "une entreprise fictive"}. Une phrase ne vous convient pas ? Modifiez-la ci-dessous : les prochains e-mails partent avec votre nouveau texte.
          </p>
          <div className="mt-3 space-y-2">
            {previews.map((m) => (
              <details key={m.step} className="rounded-2xl bg-slate-50 p-4 ring-1 ring-slate-200" open={m.step === 1}>
                <summary className="cursor-pointer font-semibold text-navy">
                  {m.step === 1 ? "Le message envoyé (un seul, sans relance)" : m.step === 4 ? "Si l'entreprise répond oui" : m.step === 2 ? "Relance (3 jours après, sans réponse)" : "Dernier message (7 jours après, sans réponse)"}
                  <span className="font-normal text-slate-500"> · Objet : {m.subject}</span>
                </summary>
                <p className="mt-3 text-sm leading-6 whitespace-pre-line text-slate-800">{m.text}</p>
              </details>
            ))}
          </div>
          {canEdit && (
            <details className="mt-3 rounded-2xl p-4 ring-1 ring-teal/40" data-testid="campaign-email-edit">
              <summary className="cursor-pointer font-semibold text-teal-700">Modifier mon e-mail</summary>
              <EditEmailForm
                id={b.id}
                title={presented.headline ?? b.ad_title ?? ""}
                points={presented.points ?? b.ad_points ?? []}
                text={presented.description ?? b.ad_text ?? ""}
                signer={b.ad_signer ?? presented.person ?? ""}
                proof={presented.proof ?? b.ad_proof ?? ""}
                offer={presented.freebie ?? b.ad_offer ?? ""}
              />
            </details>
          )}
          <p className="mt-3 text-xs text-slate-500">
            Le premier e-mail ne contient ni lien ni image, et nous ne suivons pas les ouvertures : c&apos;est ce qui le fait arriver en boîte de réception plutôt qu&apos;en indésirables. Nous suivons ce qui compte : visites de votre fiche, réponses et demandes de mise en relation. Une entreprise déjà contactée par une campagne ne l&apos;est jamais par une autre.
          </p>
        </section>
      )}

      <section
        className="rounded-3xl bg-white p-5 shadow-sm ring-1 ring-slate-200"
        aria-labelledby="jour"
      >
        <h2 id="jour" className="font-heading text-lg font-extrabold text-navy">
          À qui nous vous avons présenté
        </h2>
        <PresentedByDay
          presented={report.presented}
          startsAt={b.starts_at}
          basePath={`/dashboard/visibilite/${b.id}`}
          day={typeof sp.jour === "string" ? sp.jour : undefined}
          now={now}
          emptyToday={
            waiting ??
            "Les présentations du jour partent au fil de la journée (du lundi au vendredi pour les e-mails, sauf les jours fériés). Revenez un peu plus tard."
          }
        />
      </section>

      <p className="text-center text-sm text-slate-500">
        Chaque soir, du lundi au vendredi sauf les jours fériés, vous recevez par
        e-mail le bilan de votre campagne et les entreprises à relancer.
      </p>
    </div>
  );
}
