'use client';

import { HandCoins } from 'lucide-react';
import { useRef, useState } from 'react';

import { RegionLoadError } from '@/components/shared/region-load-error';
import { SectionTitle } from '@/components/shared/section-title';
import { useBanner } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { ErrorText } from '@/components/ui/error-text';
import { Field } from '@/components/ui/field';
import { InlinePending } from '@/components/ui/inline-pending';
import { Input } from '@/components/ui/input';
import { usePendingTask, useServerAction } from '@/hooks/use-server-action';
import { useSettleOnChange } from '@/hooks/use-settle-on-change';
import { describeFailure } from '@werkflow/copy/action-messages';
import type { ActionResult } from '@/lib/action-result';
import {
  paymentTermsLabel,
  type CustomerPaymentTerms,
  type PaymentTerms,
} from '@/lib/invoices/customer-payment-terms';
import { saveCustomerPaymentTerms } from '@/lib/invoices/customer-payment-terms-actions';
import { parsePaymentTermsText, percentInput, type PaymentTermsText } from '@/lib/invoices/draft-form';
import { focusFirstInvalidField } from '@/lib/ui/field-validation';

const FIELD_IDS = {
  paymentDueDays: 'client-payment-due',
  discountPercent: 'client-discount-percent',
  discountDays: 'client-discount-days',
} as const;

const SAVE_FAILED = 'Die Zahlungsbedingungen konnten nicht gespeichert werden. Versuche es erneut.';
const FAILURE_MESSAGES: Readonly<Record<string, string>> = {
  stale_version:
    'Jemand hat die Zahlungsbedingungen inzwischen geändert. Schließe den Dialog und öffne ihn erneut, um den neuen Stand zu sehen.',
  client_archived: 'Der Kunde ist archiviert. Stelle ihn wieder her, um Zahlungsbedingungen festzulegen.',
  client_not_found: 'Diesen Kunden gibt es nicht mehr.',
  not_authorized: 'Nur Admin und Büro legen Zahlungsbedingungen fest.',
};

type Form = PaymentTermsText & { own: boolean };

/**
 * The customer's own terms, or empty fields while it has none: the page's
 * copy of the organization's terms may be older than the Einstellungen, and a
 * copied value would become the customer's own.
 */
function paymentTermsFormOf(terms: CustomerPaymentTerms): Form {
  const own = terms.own;
  return {
    own: own !== null,
    paymentDueDays: own ? String(own.paymentDueDays) : '',
    discountPercent: percentInput(own?.discountBasisPoints ?? null),
    discountDays: own === null || own.discountDays === null ? '' : String(own.discountDays),
  };
}

/** Own terms or „wie in den Einstellungen“ (null), or the message of each field at fault. */
function parsePaymentTermsForm(
  form: Form,
): { ok: true; terms: PaymentTerms | null } | { ok: false; errors: Record<string, string> } {
  if (!form.own) return { ok: true, terms: null };
  const errors: Record<string, string> = {};
  const terms = parsePaymentTermsText(form, FIELD_IDS, errors);
  return terms ? { ok: true, terms } : { ok: false, errors };
}

function OwnTermsFields({
  form,
  onChange,
  errors,
}: {
  form: Form;
  onChange: (form: Form) => void;
  errors: Record<string, string>;
}) {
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
          autoComplete="off"
          value={form.paymentDueDays}
          onChange={(event) => onChange({ ...form, paymentDueDays: event.target.value })}
        />
      </Field>
      <Field
        label="Skonto in %"
        htmlFor={FIELD_IDS.discountPercent}
        error={errors[FIELD_IDS.discountPercent]}
      >
        <Input
          inputMode="decimal"
          autoComplete="off"
          value={form.discountPercent}
          placeholder="Kein Skonto"
          onChange={(event) => onChange({ ...form, discountPercent: event.target.value })}
        />
      </Field>
      <Field
        label="Skontofrist in Tagen"
        htmlFor={FIELD_IDS.discountDays}
        error={errors[FIELD_IDS.discountDays]}
      >
        <Input
          inputMode="numeric"
          autoComplete="off"
          value={form.discountDays}
          onChange={(event) => onChange({ ...form, discountDays: event.target.value })}
        />
      </Field>
    </div>
  );
}

/** Own terms instead of the Einstellungen, which it names while off. */
function OwnTermsToggle({
  own,
  organization,
  onChange,
}: {
  own: boolean;
  organization: PaymentTerms;
  onChange: (own: boolean) => void;
}) {
  return (
    <label className="flex items-start gap-2 text-sm">
      <Checkbox checked={own} onCheckedChange={(checked) => onChange(checked === true)} />
      <span className="font-medium">
        Eigene Zahlungsbedingungen
        <span className="block font-normal text-muted-foreground">
          {own
            ? 'Gelten statt der Einstellungen.'
            : `Sonst wie in den Einstellungen: ${paymentTermsLabel(organization)}.`}
        </span>
      </span>
    </label>
  );
}

/**
 * Own terms or „wie in den Einstellungen“. The version stays the one the
 * dialog opened with: another session's change meanwhile refuses the save
 * instead of being overwritten.
 */
function PaymentTermsDialog({
  terms,
  onSave,
  onClose,
}: {
  terms: CustomerPaymentTerms;
  onSave: (terms: PaymentTerms | null, expectedVersion: number) => Promise<ActionResult>;
  onClose: () => void;
}) {
  const [form, setForm] = useState<Form>(() => paymentTermsFormOf(terms));
  const [expectedVersion] = useState(terms.version);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [failure, setFailure] = useState<string | null>(null);
  const { run, isPending: pending } = usePendingTask();

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    const parsed = parsePaymentTermsForm(form);
    setErrors(parsed.ok ? {} : parsed.errors);
    if (!parsed.ok) {
      focusFirstInvalidField(parsed.errors);
      return;
    }
    const next = parsed.terms;
    void run(async () => {
      setFailure(null);
      const result = await onSave(next, expectedVersion).catch(() => null);
      if (result?.success) {
        onClose();
        return;
      }
      setFailure(result ? describeFailure(result.error, FAILURE_MESSAGES, SAVE_FAILED) : SAVE_FAILED);
    });
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()} pending={pending}>
      <DialogContent>
        <form onSubmit={submit} className="contents" noValidate>
          <DialogHeader>
            <DialogTitle>Zahlungsbedingungen</DialogTitle>
            <DialogDescription>
              Neue Rechnungsentwürfe an diesen Kunden beginnen damit. Entwürfe, die es schon gibt, und
              Korrekturen behalten ihre Bedingungen.
            </DialogDescription>
          </DialogHeader>
          <DialogBody>
            {/* While the save runs, no field takes an edit the save would not carry. */}
            <fieldset disabled={pending} className="space-y-5">
              <OwnTermsToggle
                own={form.own}
                organization={terms.organization}
                onChange={(own) => setForm({ ...form, own })}
              />
              {form.own && <OwnTermsFields form={form} onChange={setForm} errors={errors} />}
              <ErrorText>{failure}</ErrorText>
            </fieldset>
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={pending}>
              Abbrechen
            </Button>
            <Button type="submit" pending={pending}>
              Speichern
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/**
 * The customer's Zahlungsbedingungen: its own Zahlungsziel and Skonto, or the
 * organization's from the Einstellungen. A new invoice draft to this customer
 * as Rechnungsempfänger starts with them. Admin and Büro only, like the page.
 */
export function ClientPaymentTermsSection({
  clientId,
  archived,
  terms,
}: {
  clientId: string;
  /** An archived customer takes no change. */
  archived: boolean;
  /** Null for a failed read. */
  terms: CustomerPaymentTerms | null;
}) {
  // The terms the open dialog started from; null while it is closed.
  const [openedWith, setOpenedWith] = useState<CustomerPaymentTerms | null>(null);
  const { showBanner } = useBanner();
  const settle = useSettleOnChange(terms);
  // The render the save carries in its answer can land before the wait starts: wait from before the call.
  const since = useRef(0);
  const save = useServerAction(saveCustomerPaymentTerms, {
    settle: (result) => (result.success ? settle(since.current) : Promise.resolve()),
  });

  const onSave = async (next: PaymentTerms | null, expectedVersion: number) => {
    since.current = settle.markChange();
    const result = await save.run({ clientId, expectedVersion, terms: next });
    if (result.success) {
      showBanner({
        variant: 'success',
        message: next
          ? 'Zahlungsbedingungen gespeichert. Neue Rechnungsentwürfe an diesen Kunden beginnen damit.'
          : 'Gespeichert. Neue Rechnungsentwürfe an diesen Kunden nehmen die Einstellungen.',
      });
    }
    return result;
  };

  return (
    <section aria-labelledby="zahlungsbedingungen-title" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <SectionTitle id="zahlungsbedingungen-title" icon={<HandCoins className="size-4" />}>
          Zahlungsbedingungen
        </SectionTitle>
        <div className="flex items-center gap-2">
          <InlinePending active={save.isSettling} label="Zahlungsbedingungen werden aktualisiert" />
          {!archived && terms && (
            <Button type="button" variant="outline" size="sm" onClick={() => setOpenedWith(terms)}>
              Zahlungsbedingungen ändern
            </Button>
          )}
        </div>
      </div>
      {terms ? (
        <div className="rounded-lg border p-3 text-sm sm:p-4">{renderPaymentTerms(terms)}</div>
      ) : (
        <RegionLoadError title="Die Zahlungsbedingungen dieses Kunden konnten nicht geladen werden" />
      )}
      {/* A failed refresh while the dialog is open keeps it, with the terms it opened with, so no typed value is lost. */}
      {openedWith && (
        <PaymentTermsDialog terms={terms ?? openedWith} onSave={onSave} onClose={() => setOpenedWith(null)} />
      )}
    </section>
  );
}

function renderPaymentTerms(terms: CustomerPaymentTerms) {
  return (
    <>
      <p className="font-medium">
        {terms.own
          ? paymentTermsLabel(terms.own)
          : `Wie in den Einstellungen (${paymentTermsLabel(terms.organization)})`}
      </p>
      <p className="mt-1 text-muted-foreground">
        {terms.own
          ? 'Gelten für neue Rechnungsentwürfe an diesen Kunden.'
          : 'Neue Rechnungsentwürfe an diesen Kunden nehmen die Zahlungsbedingungen aus den Einstellungen.'}
      </p>
    </>
  );
}
