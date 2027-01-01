'use client';

import { Pencil } from 'lucide-react';
import { useState } from 'react';

import type { RetryStale } from '@/components/dokumente/stale-record-guard';
import { SiteContactFields } from '@/components/auftraege/shared/site-contact-fields';
import { SiteRecipientChoice } from '@/components/auftraege/shared/site-recipient-choice';
import { DialogLayout } from '@/components/shared/dialog-layout';
import { FormPair } from '@/components/shared/form-body';
import { RegionLoadError } from '@/components/shared/region-load-error';
import { StaleRegion } from '@/components/shared/stale-region';
import { useBanner } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { DatePicker } from '@/components/ui/date-picker';
import { Field } from '@/components/ui/field';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { Textarea } from '@/components/ui/textarea';
import { useGroupRead } from '@/hooks/use-group-read';
import { useHydrated } from '@/hooks/use-hydrated';
import { useJobEntityOptions } from '@/hooks/use-job-entity-options';
import { usePendingTask } from '@/hooks/use-server-action';
import { useSettleOnChange } from '@/hooks/use-settle-on-change';
import { describeFailure } from '@werkflow/copy/action-messages';
import type { ManagerAssigneeOption } from '@/lib/members/profile-name';
import { updateOffer } from '@/lib/offers/actions';
import { ownWrites } from '@/lib/realtime/own-writes';
import {
  headerRecipientToSave,
  shownHeaderRecipient,
  type HeaderRecipientChoice,
} from '@/lib/offers/header-recipient';
import { parseSkontoTierForms, skontoTierForms, type SkontoTierForm } from '@/lib/offers/skonto-tier-form';
import type { OfferDetail } from '@/lib/offers/types';
import { focusFirstInvalidField } from '@/lib/ui/field-validation';
import { parseIsoLocalDate, toLocalDateString } from '@/lib/utils';
import {
  OFFER_FAILURE_MESSAGES,
  OFFER_TITLE_FIELD,
  OfferTitleField,
  offerTitleError,
} from './offer-customer-fields';
import { useKeptRecordGuard } from '@/components/shared/kept-record';
import { OfferSkontoTierFields } from './offer-skonto-tier-fields';
import { TextBlockPicker } from './textbausteine/text-block-picker';

const VALID_UNTIL_FIELD = 'offer-valid-until';
const OWNER_FIELD = 'offer-owner';
const RECIPIENT_FIELD = 'offer-recipient';

const HEADER_FAILURE_MESSAGES: Readonly<Record<string, string>> = {
  ...OFFER_FAILURE_MESSAGES,
  offer_changed:
    'Jemand hat das Angebot gerade geändert. Schließe das Fenster und öffne es erneut, dann siehst du die aktuelle Fassung.',
  offer_not_editable: 'Das Angebot ist kein Entwurf mehr. Seinen Kopf kannst du nicht mehr ändern.',
  offer_not_found: 'Das Angebot gibt es nicht mehr.',
  recipient_not_found: 'Den Rechnungsempfänger gibt es nicht mehr. Wähle einen anderen.',
  recipient_archived: 'Der Rechnungsempfänger ist archiviert. Wähle einen anderen.',
  owner_not_found: 'Die verantwortliche Person gehört nicht mehr zum Büro. Wähle eine andere.',
};
const SAVE_FAILED = OFFER_FAILURE_MESSAGES.save_failed ?? '';
const OWNERS_FAILED = 'Die Personen des Büros konnten nicht geladen werden.';

type HeaderForm = {
  title: string;
  siteId: string;
  contactId: string;
  /** Untouched, the recipient the offer records; else the office's choice, null for the customer. */
  recipient: HeaderRecipientChoice;
  /** `YYYY-MM-DD`, or empty while the date is cleared. */
  validUntil: string;
  openingText: string;
  closingText: string;
  ownerUserId: string;
  /** „Skonto für Anzahlung“ as typed, in the form's order. */
  skontoTiers: SkontoTierForm[];
};

function formOf(offer: OfferDetail): HeaderForm {
  return {
    title: offer.title,
    siteId: offer.site?.id ?? '',
    contactId: offer.contact?.id ?? '',
    recipient: { chosen: false },
    validUntil: offer.validUntil,
    openingText: offer.openingText,
    closingText: offer.closingText,
    ownerUserId: offer.owner?.userId ?? '',
    skontoTiers: skontoTierForms(offer.skontoTiers),
  };
}

function headerErrors(form: HeaderForm): Record<string, string | undefined> {
  return {
    [OFFER_TITLE_FIELD]: offerTitleError(form.title),
    [VALID_UNTIL_FIELD]: form.validUntil ? undefined : 'Wähle, bis wann das Angebot gilt.',
    [OWNER_FIELD]: form.ownerUserId ? undefined : 'Wähle, wer für das Angebot verantwortlich ist.',
    ...parseSkontoTierForms(form.skontoTiers).errors,
  };
}

/** The save's input: an empty choice is none, the recipient as headerRecipientToSave sends it, the tiers go by share. */
function headerInput(offer: OfferDetail, expectedVersion: number, attemptKey: string, form: HeaderForm) {
  return {
    offerId: offer.id,
    expectedVersion,
    attemptKey,
    title: form.title,
    siteId: form.siteId || null,
    contactId: form.contactId || null,
    recipientClientId: headerRecipientToSave(offer, form.recipient),
    validUntil: form.validUntil,
    openingText: form.openingText,
    closingText: form.closingText,
    ownerUserId: form.ownerUserId,
    skontoTiers: parseSkontoTierForms(form.skontoTiers).tiers,
  };
}

/**
 * „Bearbeiten“ of a draft with the office's members its picker offers. A refresh that fails to read them
 * keeps the open dialog and what was typed in it.
 */
export function OfferHeaderEdit({
  offer,
  owners,
}: {
  offer: OfferDetail;
  /** Null when this render could not read them. */
  owners: readonly ManagerAssigneeOption[] | null;
}) {
  const { shown, stale } = useGroupRead(owners, offer.id);
  // The offer stays on screen; only its editing waits for the office's members.
  if (!shown) {
    return <RegionLoadError title="Bearbeiten ist gerade nicht möglich">{OWNERS_FAILED}</RegionLoadError>;
  }
  return (
    <StaleRegion {...stale} notice={OWNERS_FAILED}>
      <EditOfferHeaderButton
        offer={offer}
        owners={shown}
        retryOwners={stale.stale ? stale.onRetry : undefined}
      />
    </StaleRegion>
  );
}

/** „Bearbeiten“ on the page of an offer in „Entwurf“. */
function EditOfferHeaderButton({
  offer,
  owners,
  retryOwners,
}: {
  offer: OfferDetail;
  owners: readonly ManagerAssigneeOption[];
  retryOwners: RetryStale;
}) {
  const hydrated = useHydrated();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        variant="outline"
        data-focus-key="offer-edit"
        onClick={() => setOpen(true)}
        disabled={!hydrated}
      >
        <Pencil className="size-4" />
        Bearbeiten
      </Button>
      {open && (
        <OfferHeaderDialog
          offer={offer}
          owners={owners}
          retryOwners={retryOwners}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}

/**
 * „Angebotskopf bearbeiten“: every header field but the customer, saved
 * together against the version the dialog opened with. A save another
 * session made meanwhile refuses this one instead of being overwritten. The
 * dialog stays pending until the page shows the saved header.
 */
function useOfferHeader(offer: OfferDetail, onClose: () => void) {
  const { showBanner } = useBanner();
  // The saved header is on screen once the page renders the version the save answered.
  const settle = useSettleOnChange(offer.version);
  const [expectedVersion] = useState(offer.version);
  const [form, setFormState] = useState(() => formOf(offer));
  // A changed form gets a new key: only a repeat of the same press answers from the first save.
  const [attemptKey, setAttemptKey] = useState(() => crypto.randomUUID());
  const setForm = (next: HeaderForm) => {
    setFormState(next);
    setAttemptKey(crypto.randomUUID());
  };
  const [attempted, setAttempted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { run, isPending: pending } = usePendingTask();
  const errors = headerErrors(form);
  const shown = attempted ? errors : {};

  const submit = () => {
    setAttempted(true);
    if (focusFirstInvalidField(errors)) return;
    void run(async () => {
      setError(null);
      const since = settle.markChange();
      // Recorded, so this tab skips the Realtime echo of its own save (lib/realtime/own-writes.ts).
      const result = await ownWrites
        .track(updateOffer(headerInput(offer, expectedVersion, attemptKey, form)))
        .catch(() => null);
      if (!result?.success) {
        setError(result ? describeFailure(result.error, HEADER_FAILURE_MESSAGES, SAVE_FAILED) : SAVE_FAILED);
        return;
      }
      // A save that changed nothing keeps the version, and a retry after a lost answer can name the
      // version the page already shows; only another version waits, and its missing refresh warns.
      const confirmed =
        result.version === expectedVersion ||
        result.version === offer.version ||
        (await settle.confirmChange(since));
      onClose();
      if (confirmed) showBanner({ variant: 'success', message: 'Angebot gespeichert.' });
    });
  };

  return { form, setForm, shown, pending, submit, error };
}

function OfferHeaderDialog({
  offer,
  owners,
  retryOwners,
  onClose,
}: {
  offer: OfferDetail;
  owners: readonly ManagerAssigneeOption[];
  /** Set while the last read of the office's members failed. */
  retryOwners: RetryStale;
  onClose: () => void;
}) {
  const { form, setForm, shown, pending, submit, error } = useOfferHeader(offer, onClose);
  const guard = useKeptRecordGuard(submit, retryOwners);
  return (
    <DialogLayout
      open
      onOpenChange={(open) => !open && onClose()}
      title="Angebotskopf bearbeiten"
      description={`${offer.offerNumber} für ${offer.client.name}. Den Kunden kannst du nicht ändern.`}
      size="form"
      showDescriptionOnPhone
      state={{
        kind: 'form',
        form: {
          kind: 'ready',
          onSubmit: guard.onWrite,
          feedback: guard.feedback,
          submit: { label: 'Speichern', pending },
          error,
          sections: [
            {
              fields: (
                <OfferHeaderFields
                  offer={offer}
                  owners={owners}
                  form={form}
                  setForm={setForm}
                  shown={shown}
                  pending={pending}
                />
              ),
            },
            {
              title: 'Skonto für Anzahlung',
              fields: (
                <OfferSkontoTierFields
                  inForm
                  tiers={form.skontoTiers}
                  onChange={(skontoTiers) => setForm({ ...form, skontoTiers })}
                  errors={shown}
                  pending={pending}
                />
              ),
            },
            { title: 'Texte', fields: <OfferTextFields form={form} setForm={setForm} pending={pending} /> },
          ],
        },
      }}
    />
  );
}

type HeaderFieldsProps = Pick<ReturnType<typeof useOfferHeader>, 'form' | 'setForm' | 'shown' | 'pending'> & {
  offer: OfferDetail;
  owners: readonly ManagerAssigneeOption[];
};

/** Title, parties, validity and owner; the marks show after the first press. */
function OfferHeaderFields({ offer, owners, form, setForm, shown, pending }: HeaderFieldsProps) {
  const recipient = shownHeaderRecipient(offer, form.siteId, form.recipient);
  return (
    <>
      <OfferTitleField
        value={form.title}
        onChange={(title) => setForm({ ...form, title })}
        error={shown[OFFER_TITLE_FIELD]}
        disabled={pending}
      />
      <SiteContactFields
        pairs
        density="form"
        clientId={offer.client.id}
        siteId={form.siteId}
        contactId={form.contactId}
        onSiteChange={(siteId) => setForm({ ...form, siteId })}
        onContactChange={(contactId) => setForm({ ...form, contactId })}
        disabled={pending}
        idPrefix="offer"
      />
      <RecipientField
        recipient={recipient}
        onChange={(next) => setForm({ ...form, recipient: { chosen: true, recipient: next } })}
        disabled={pending}
      />
      <SiteRecipientChoice
        siteId={form.siteId || null}
        chosenId={recipient?.id ?? offer.client.id}
        onChoose={(next) => setForm({ ...form, recipient: { chosen: true, recipient: next } })}
        disabled={pending}
      />
      <FormPair>
        <Field
          density="form"
          label="Gültig bis"
          htmlFor={VALID_UNTIL_FIELD}
          required
          error={shown[VALID_UNTIL_FIELD]}
        >
          <DatePicker
            value={parseIsoLocalDate(form.validUntil)}
            onChange={(date) => setForm({ ...form, validUntil: date ? toLocalDateString(date) : '' })}
            disabled={pending}
          />
        </Field>
        <Field
          density="form"
          label="Verantwortlich"
          htmlFor={OWNER_FIELD}
          required
          error={shown[OWNER_FIELD]}
        >
          <SearchableSelect
            value={form.ownerUserId}
            onChange={(ownerUserId) => setForm({ ...form, ownerUserId })}
            options={ownerOptions(owners, offer.owner)}
            placeholder="Person wählen"
            searchPlaceholder="Person suchen…"
            emptyMessage="Niemand gefunden"
            disabled={pending}
          />
        </Field>
      </FormPair>
    </>
  );
}

/** Einleitung and Schluss, which the offer prints around its positions. */
function OfferTextFields({
  form,
  setForm,
  pending,
}: Pick<HeaderFieldsProps, 'form' | 'setForm' | 'pending'>) {
  return (
    <>
      <div className="min-w-0 space-y-2">
        <Field density="form" label="Einleitung" htmlFor="offer-opening-text">
          <Textarea
            value={form.openingText}
            onChange={(event) => setForm({ ...form, openingText: event.target.value })}
            maxLength={4000}
            rows={3}
            disabled={pending}
          />
        </Field>
        <TextBlockPicker
          kind="einleitung"
          id="offer-opening-text-block"
          label="Textbaustein in die Einleitung einfügen"
          current={form.openingText}
          onInsert={(openingText) => setForm({ ...form, openingText })}
          disabled={pending}
        />
      </div>
      <div className="min-w-0 space-y-2">
        <Field density="form" label="Schluss" htmlFor="offer-closing-text">
          <Textarea
            value={form.closingText}
            onChange={(event) => setForm({ ...form, closingText: event.target.value })}
            maxLength={4000}
            rows={3}
            disabled={pending}
          />
        </Field>
        <TextBlockPicker
          kind="schluss"
          id="offer-closing-text-block"
          label="Textbaustein in den Schluss einfügen"
          current={form.closingText}
          onInsert={(closingText) => setForm({ ...form, closingText })}
          disabled={pending}
        />
      </div>
    </>
  );
}

/** The office's members; a responsible person who left the office stays offered until changed. */
function ownerOptions(owners: readonly ManagerAssigneeOption[], current: OfferDetail['owner']) {
  const options = owners.map((owner) => ({ value: owner.userId, label: owner.name }));
  return current && !owners.some((owner) => owner.userId === current.userId)
    ? [{ value: current.userId, label: current.name }, ...options]
    : options;
}

/**
 * Any active customer of the organization; „Der Kunde selbst“ follows the
 * default, the customer, as the offer's create does.
 */
function RecipientField({
  recipient,
  onChange,
  disabled,
}: {
  recipient: { id: string; name: string } | null;
  onChange: (recipient: { id: string; name: string } | null) => void;
  disabled: boolean;
}) {
  const search = useJobEntityOptions(
    { kind: 'clients', purpose: 'customer-work' },
    recipient ? [recipient.id] : [],
    recipient ? [{ value: recipient.id, label: recipient.name }] : undefined,
  );
  return (
    <Field
      density="form"
      label="Rechnungsempfänger"
      htmlFor={RECIPIENT_FIELD}
      description={recipient ? undefined : 'Ohne Auswahl bekommt der Kunde die Rechnung.'}
    >
      <SearchableSelect
        value={recipient?.id ?? ''}
        onChange={(id) => {
          const option = search.options.find((entry) => entry.value === id);
          onChange(id && option ? { id, name: option.label } : null);
        }}
        options={search.options}
        onSearchChange={search.onSearchChange}
        loading={search.loading}
        loadFailure={search.loadFailure}
        onLoadMore={search.onLoadMore}
        placeholder="Der Kunde selbst"
        searchPlaceholder="Kunde suchen…"
        emptyMessage="Kein Kunde gefunden"
        allowNone
        noneLabel="Der Kunde selbst"
        disabled={disabled}
      />
    </Field>
  );
}
