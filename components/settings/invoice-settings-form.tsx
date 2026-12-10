'use client';

import { useState } from 'react';

import { useBanner } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { ErrorText } from '@/components/ui/error-text';
import { Field } from '@/components/ui/field';
import { InlinePending } from '@/components/ui/inline-pending';
import { Input } from '@/components/ui/input';
import { useServerAction } from '@/hooks/use-server-action';
import { describeFailure } from '@werkflow/copy/action-messages';
import { parseDays, parsePercentBasisPoints, percentInput } from '@/lib/invoices/draft-form';
import type { InvoiceSettings, InvoiceTermsValues } from '@/lib/invoices/settings';
import { saveInvoiceSettings } from '@/lib/invoices/settings-actions';
import { NOTHING_TO_SAVE } from '@/lib/settings/save-answers';
import { focusFirstInvalidField } from '@/lib/ui/field-validation';

const FIELD_IDS = {
  paymentDueDays: 'invoice-settings-payment-due',
  discountPercent: 'invoice-settings-discount-percent',
  discountDays: 'invoice-settings-discount-days',
} as const;

const MESSAGES: Readonly<Record<string, string>> = {
  organization_changed:
    'Du hast inzwischen die Organisation gewechselt. Lade die Seite neu, bevor du Einstellungen speicherst.',
  not_authorized: 'Nur Admins ändern die Rechnungseinstellungen.',
  stale_version: 'Jemand hat die Einstellungen inzwischen geändert. Lade die Seite neu.',
  save_failed: 'Die Einstellungen konnten nicht gespeichert werden. Bitte versuche es erneut.',
};

type Form = {
  paymentDueDays: string;
  discountPercent: string;
  discountDays: string;
};

function settingsFormOf(settings: InvoiceSettings): Form {
  return {
    paymentDueDays: String(settings.paymentDueDays),
    discountPercent: percentInput(settings.discountBasisPoints),
    discountDays: settings.discountDays === null ? '' : String(settings.discountDays),
  };
}

/** The typed terms, or the message of each field at fault. */
function parseForm(
  form: Form,
): { ok: true; values: InvoiceTermsValues } | { ok: false; errors: Record<string, string> } {
  const errors: Record<string, string> = {};
  const paymentDueDays = parseDays(form.paymentDueDays, 0);
  if (paymentDueDays === null)
    errors[FIELD_IDS.paymentDueDays] = 'Gib das Zahlungsziel in Tagen an (0 bis 365).';
  const hasDiscount = form.discountPercent.trim() !== '' || form.discountDays.trim() !== '';
  const discountBasisPoints = hasDiscount ? parsePercentBasisPoints(form.discountPercent) : null;
  const discountDays = hasDiscount ? parseDays(form.discountDays, 1) : null;
  if (hasDiscount && discountBasisPoints === null) {
    errors[FIELD_IDS.discountPercent] = 'Gib den Skonto in Prozent an, zum Beispiel 2 oder 2,5.';
  }
  if (hasDiscount && (discountDays === null || (paymentDueDays !== null && discountDays > paymentDueDays))) {
    errors[FIELD_IDS.discountDays] = 'Gib die Skontofrist in Tagen an, höchstens bis zum Zahlungsziel.';
  }
  if (Object.keys(errors).length > 0 || paymentDueDays === null) return { ok: false, errors };
  return { ok: true, values: { paymentDueDays, discountDays, discountBasisPoints } };
}

type FieldProps = {
  form: Form;
  update: (patch: Partial<Form>) => void;
  errors: Record<string, string>;
  disabled: boolean;
};

function PaymentTermsFields({ form, update, errors, disabled }: FieldProps) {
  return (
    <div className="grid gap-4 sm:grid-cols-3">
      <Field
        label="Zahlungsziel in Tagen"
        htmlFor={FIELD_IDS.paymentDueDays}
        required
        error={errors[FIELD_IDS.paymentDueDays]}
      >
        <Input
          inputMode="numeric"
          value={form.paymentDueDays}
          onChange={(event) => update({ paymentDueDays: event.target.value })}
          autoComplete="off"
          disabled={disabled}
        />
      </Field>
      <Field
        label="Skonto in %"
        htmlFor={FIELD_IDS.discountPercent}
        error={errors[FIELD_IDS.discountPercent]}
      >
        <Input
          inputMode="decimal"
          value={form.discountPercent}
          onChange={(event) => update({ discountPercent: event.target.value })}
          placeholder="Kein Skonto"
          autoComplete="off"
          disabled={disabled}
        />
      </Field>
      <Field
        label="Skontofrist in Tagen"
        htmlFor={FIELD_IDS.discountDays}
        error={errors[FIELD_IDS.discountDays]}
      >
        <Input
          inputMode="numeric"
          value={form.discountDays}
          onChange={(event) => update({ discountDays: event.target.value })}
          autoComplete="off"
          disabled={disabled}
        />
      </Field>
    </div>
  );
}

/** The form's text, its errors, and the save: unchanged answers „nothing to save“. */
function useSettingsSave(settings: InvoiceSettings, organizationId: string) {
  const { showBanner } = useBanner();
  const [form, setForm] = useState(() => settingsFormOf(settings));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [failure, setFailure] = useState<string | null>(null);
  const { run, isPending } = useServerAction(saveInvoiceSettings);
  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    const parsed = parseForm(form);
    setErrors(parsed.ok ? {} : parsed.errors);
    if (!parsed.ok) {
      focusFirstInvalidField(parsed.errors);
      return;
    }
    if (JSON.stringify(form) === JSON.stringify(settingsFormOf(settings))) {
      showBanner(NOTHING_TO_SAVE);
      return;
    }
    setFailure(null);
    const result = await run({
      organizationId,
      expectedVersion: settings.version,
      settings: parsed.values,
    }).catch(() => null);
    if (!result?.success) {
      setFailure(describeFailure(result?.error ?? 'save_failed', MESSAGES, MESSAGES.save_failed ?? ''));
      return;
    }
    showBanner({ variant: 'success', message: 'Rechnungseinstellungen gespeichert.' });
  };
  return {
    form,
    update: (patch: Partial<Form>) => setForm({ ...form, ...patch }),
    errors,
    failure,
    isPending,
    submit,
  };
}

type SettingsFormProps = { organizationId: string; settings: InvoiceSettings; canEdit: boolean };

/**
 * Einstellungen → Rechnungen: the Zahlungsziel and Skonto a new draft starts
 * with. Admin changes them; Büro reads them. New saved values or another
 * organization mount a new form.
 */
export function InvoiceSettingsForm(props: SettingsFormProps) {
  const { organizationId, settings } = props;
  // Keyed by the saved values, not the version: a write that changed none of them, such as the release
  // switch creating the row, keeps what is typed, and the save sends the current version.
  const saved = JSON.stringify(settingsFormOf(settings));
  return <SettingsForm key={`${organizationId}:${saved}`} {...props} />;
}

function SettingsForm({ organizationId, settings, canEdit }: SettingsFormProps) {
  const { form, update, errors, failure, isPending, submit } = useSettingsSave(settings, organizationId);
  const disabled = !canEdit || isPending;
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          Zahlungsbedingungen für neue Entwürfe
          <InlinePending active={isPending} label="Rechnungseinstellungen werden gespeichert" />
        </CardTitle>
        {!canEdit && <CardDescription>Nur Admins ändern diese Einstellungen.</CardDescription>}
      </CardHeader>
      <form onSubmit={submit} noValidate>
        <CardContent>
          <PaymentTermsFields form={form} update={update} errors={errors} disabled={disabled} />
        </CardContent>
        {canEdit && (
          <CardFooter className="flex flex-col items-start gap-3 border-t sm:flex-row sm:items-center sm:justify-between">
            <ErrorText>{failure}</ErrorText>
            <Button type="submit" pending={isPending} className="sm:ml-auto">
              Speichern
            </Button>
          </CardFooter>
        )}
      </form>
    </Card>
  );
}
