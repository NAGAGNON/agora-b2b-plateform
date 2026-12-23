"use client";

import { useActionState, useState } from "react";
import Link from "next/link";
import { MessageSquareText, X } from "lucide-react";
import { contactCompanyAsGuest } from "@/app/actions/company-contact";
import type { ActionResult } from "@/lib/validation";
import { Checkbox, Field, FieldError, Input, Textarea } from "@/components/ui/form";
import { SubmitButton } from "@/components/ui/submit-button";
import { Notice } from "@/components/ui/notice";

type Values = { name: string; company: string; email: string; phone: string; message: string };
const EMPTY: Values = { name: "", company: "", email: "", phone: "", message: "" };

/** Écrire à l'entreprise sans créer de compte (visiteur arrivé depuis l'e-mail de présentation). */
export function GuestContactCompany({ companyId, companyName, autoOpen }: { companyId: string; companyName: string; autoOpen: boolean }) {
  const [open, setOpen] = useState(autoOpen);
  const [values, setValues] = useState<Values>(EMPTY);
  const [attempt, setAttempt] = useState(0);
  const [state, action] = useActionState(async (prev: ActionResult | null, fd: FormData) => {
    setAttempt((a) => a + 1);
    setValues({
      name: String(fd.get("name") ?? ""),
      company: String(fd.get("company") ?? ""),
      email: String(fd.get("email") ?? ""),
      phone: String(fd.get("phone") ?? ""),
      message: String(fd.get("message") ?? ""),
    });
    return contactCompanyAsGuest(prev, fd);
  }, null);
  const fe = state && !state.ok ? state.fieldErrors : undefined;

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        data-testid="guest-contact-company"
        className="inline-flex h-12 items-center justify-center gap-2 rounded-xl bg-teal px-5 text-sm font-bold text-navy shadow-lg transition hover:brightness-105"
      >
        <MessageSquareText className="size-4" aria-hidden /> Envoyer un message
      </button>
      {open && (
        <div role="dialog" aria-modal="true" aria-label={`Écrire à ${companyName}`} className="fixed inset-0 z-50 flex items-end justify-center bg-navy/50 p-0 sm:items-center sm:p-4">
          <div className="max-h-[92vh] w-full max-w-xl overflow-y-auto rounded-t-3xl bg-white p-5 shadow-2xl sm:rounded-3xl sm:p-7">
            <div className="mb-4 flex items-start justify-between gap-3">
              <div>
                <h2 className="font-heading text-xl font-extrabold text-navy">Écrire à {companyName}</h2>
                <p className="mt-1 text-sm text-slate-600">Sans création de compte. {companyName} vous répondra directement par e-mail.</p>
              </div>
              <button type="button" onClick={() => setOpen(false)} aria-label="Fermer" className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100">
                <X className="size-5" />
              </button>
            </div>
            {state?.ok ? (
              <div className="space-y-3" data-testid="guest-contact-sent">
                <Notice tone="success" title="Message envoyé">
                  {state.message}
                </Notice>
                <p className="text-sm text-slate-600">
                  Vous aussi, trouvez de nouveaux clients et des appels d&apos;offres, gratuitement :{" "}
                  <Link href={`/inscription?${new URLSearchParams({ email: values.email })}`} className="font-semibold text-teal-700 underline">
                    créer mon compte
                  </Link>
                  .
                </p>
              </div>
            ) : (
              <form action={action} className="space-y-4" noValidate key={attempt}>
                <input type="hidden" name="companyId" value={companyId} />
                <div aria-hidden className="absolute -left-[9999px] h-0 w-0 overflow-hidden">
                  <label>
                    Site web
                    <input name="website" tabIndex={-1} autoComplete="off" defaultValue="" />
                  </label>
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="Nom et prénom" name="name" error={fe?.name} required>
                    {(f) => <Input {...f} autoComplete="name" maxLength={120} defaultValue={values.name} />}
                  </Field>
                  <Field label="Entreprise" name="company" error={fe?.company} required>
                    {(f) => <Input {...f} autoComplete="organization" maxLength={160} defaultValue={values.company} />}
                  </Field>
                  <Field label="Adresse e-mail" name="email" error={fe?.email} required>
                    {(f) => <Input {...f} type="email" autoComplete="email" inputMode="email" defaultValue={values.email} />}
                  </Field>
                  <Field label="Téléphone (facultatif)" name="phone" error={fe?.phone}>
                    {(f) => <Input {...f} type="tel" autoComplete="tel" inputMode="tel" maxLength={30} defaultValue={values.phone} />}
                  </Field>
                </div>
                <Field label="Votre message" name="message" error={fe?.message} required hint="Votre besoin, vos délais, et le meilleur moment pour vous joindre.">
                  {(f) => <Textarea {...f} rows={5} minLength={10} maxLength={2000} defaultValue={values.message} />}
                </Field>
                <div>
                  <Checkbox name="consent" label={`J'accepte que mon nom, mon entreprise, mes coordonnées et mon message soient transmis à ${companyName}, pour qu'elle me réponde.`} aria-invalid={Boolean(fe?.consent)} />
                  <FieldError message={fe?.consent} />
                </div>
                {state && !state.ok && !fe && <Notice tone="error">{state.error}</Notice>}
                <SubmitButton full size="lg" pendingLabel="Envoi…">
                  Envoyer mon message
                </SubmitButton>
                <p className="text-center text-xs text-slate-500">
                  Vos coordonnées ne sont transmises qu&apos;à {companyName}.{" "}
                  <Link href="/confidentialite" className="underline">
                    Confidentialité
                  </Link>
                </p>
              </form>
            )}
          </div>
        </div>
      )}
    </>
  );
}
