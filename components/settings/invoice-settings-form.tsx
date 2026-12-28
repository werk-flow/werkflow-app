'use client';

import {
  PaymentTermsFrame,
  TERMS_GROUP,
  TERMS_READ_GROUP,
  TERMS_SUBMIT,
} from '@/components/settings/invoice-settings-parts';
import { useSavedValues } from '@/components/settings/use-saved-values';
import type { FormGroupProps } from '@/components/shared/form-body';
import { useBanner } from '@/components/ui/banner';
import { Field } from '@/components/ui/field';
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

type Values = { form: Form; errors: Record<string, string>; failure: string | null };

function PaymentTermsFields({
  values: { form, errors },
  update,
  saving,
  canEdit,
}: {
  values: Values;
  update: (patch: Partial<Form>) => void;
  /** Read-only and not disabled, so a refused field can take the focus. */
  saving: boolean;
  canEdit: boolean;
}) {
  return (
    <PaymentTermsFrame
      field={(key, { label, required }) => (
        <Field
          density="form"
          label={label}
          required={required ?? false}
          htmlFor={FIELD_IDS[key]}
          error={errors[FIELD_IDS[key]]}
        >
          <Input
            inputMode={key === 'discountPercent' ? 'decimal' : 'numeric'}
            value={form[key]}
            onChange={(event) => update({ [key]: event.target.value })}
            placeholder={key === 'discountPercent' ? 'Kein Skonto' : undefined}
            autoComplete="off"
            readOnly={saving}
            disabled={!canEdit}
          />
        </Field>
      )}
    />
  );
}

/**
 * The Zahlungsziel and Skonto a new draft starts with: the Admin's form, Büro's values to read. New saved
 * values start the form anew.
 */
export function usePaymentTermsGroup({
  organizationId,
  settings,
  canEdit,
}: {
  organizationId: string;
  settings: InvoiceSettings;
  canEdit: boolean;
}): FormGroupProps<typeof TERMS_GROUP.id> {
  const { showBanner } = useBanner();
  // Keyed by the saved values, not the version: a write that changed none of them, such as the release
  // switch creating the row, keeps what is typed, and the save sends the current version.
  const saved = JSON.stringify(settingsFormOf(settings));
  const { values, change } = useSavedValues<Values>(`${canEdit}:${saved}`, () => ({
    form: settingsFormOf(settings),
    errors: {},
    failure: null,
  }));
  const { form, failure } = values;
  const { run, isPending } = useServerAction(saveInvoiceSettings);
  const submit = async () => {
    const parsed = parseForm(form);
    change({ errors: parsed.ok ? {} : parsed.errors });
    if (!parsed.ok) {
      focusFirstInvalidField(parsed.errors);
      return;
    }
    if (JSON.stringify(form) === saved) {
      showBanner(NOTHING_TO_SAVE);
      return;
    }
    change({ failure: null });
    const result = await run({
      organizationId,
      expectedVersion: settings.version,
      settings: parsed.values,
    }).catch(() => null);
    if (!result?.success) {
      change({
        failure: describeFailure(result?.error ?? 'save_failed', MESSAGES, MESSAGES.save_failed ?? ''),
      });
      return;
    }
    showBanner({ variant: 'success', message: 'Rechnungseinstellungen gespeichert.' });
  };
  const fields = (
    <PaymentTermsFields
      values={values}
      update={(patch) => change({ form: { ...form, ...patch } })}
      saving={isPending}
      canEdit={canEdit}
    />
  );
  if (!canEdit) return { ...TERMS_READ_GROUP, state: { kind: 'read', content: fields } };
  return {
    ...TERMS_GROUP,
    state: {
      kind: 'ready',
      sections: [{ fields }],
      submit: { ...TERMS_SUBMIT, pending: isPending, pendingLabel: 'Speichert…' },
      error: failure,
      onSubmit: () => void submit(),
    },
  };
}
