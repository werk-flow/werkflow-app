'use client';

import { useState, type FormEvent } from 'react';

import { LoadingField } from '@/components/loading-states/loading-field';
import { useOrganization } from '@/components/organization/organization-context';
import { DialogLayout } from '@/components/shared/dialog-layout';
import type { EmbeddedFormState } from '@/components/shared/form-body';
import { FormPair } from '@/components/shared/form-pair';
import { EmptyState } from '@/components/ui/empty-state';
import { Field } from '@/components/ui/field';
import { SectionError } from '@/components/ui/section-error';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { TextLink } from '@/components/ui/text-link';
import { useClientRead } from '@/hooks/use-client-read';
import { useMediaQuery } from '@/hooks/use-media-query';
import { readInBackground } from '@/lib/data/background-read-client';
import type { PurchaseOrderTarget } from '@/lib/inventory/order-schemas';
import { focusFirstInvalidField } from '@/lib/ui/field-validation';
import { canAdminister } from '@/lib/org/can-administer';
import { OrderTargetFields, TARGET_KINDS, TARGET_REQUIRED } from './order-target-fields';

// „Im Shop bestellen“ (werk-flow/werkflow-planning#904, design section 2 on
// #736). A native form posts the wholesaler and the target to /api/ids/shop in
// a new window, which then opens the shop: the window opens in the click's own
// frame, so no popup blocker stops it, and it is the click's feedback. The
// login never reaches this page. Only wholesalers with a stored login are
// offered; with none, the dialog says so and only an Admin gets the way to
// set one up.

type Target = { kind: PurchaseOrderTarget['kind']; id: string };
type Location = { id: string; name: string; isActive: boolean };
type Wholesaler = { key: string; name: string };

const SETTINGS_PATH = '/einstellungen/grosshaendler';
const WHOLESALER_FIELD = 'ids-shop-wholesaler';
const WHOLESALER_LABEL = 'Großhändler';
const TARGET_LABEL = 'Bestellen für';
const SUBMIT_LABEL = 'Shop öffnen';

export function IdsShopDialog({
  open,
  onOpenChange,
  target,
  locations = [],
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The job or project the basket is for; without, the dialog asks for a job, project or Lager. */
  target?: Target | undefined;
  locations?: readonly Location[] | undefined;
}) {
  const { activeOrgId, activeOrg } = useOrganization();
  const choices = useClientRead({
    read: (signal) => readInBackground('shop-choices', { organizationId: activeOrgId ?? '' }, signal),
    deps: [activeOrgId],
    enabled: open,
    failureMessage: 'Die Großhändler konnten nicht geladen werden.',
  });
  const connected = choices.data?.wholesalers.filter((wholesaler) => wholesaler.connected) ?? null;
  const noticeHeight = useOrderNoticeHeight(Boolean(choices.failure));
  const close = () => onOpenChange(false);
  const form = useShopForm({ open, wholesalers: connected ?? [], target, locations, onOpened: close });
  return (
    <DialogLayout
      open={open}
      onOpenChange={onOpenChange}
      size="md"
      title="Im Shop bestellen"
      description="Der Shop deines Großhändlers öffnet sich in einem neuen Fenster. Den Warenkorb schickst du von dort an WerkFlow zurück."
      state={
        choices.failure || connected?.length === 0
          ? {
              kind: 'ready',
              content: (
                <div style={{ minHeight: target ? undefined : noticeHeight }}>
                  {choices.failure ? (
                    <SectionError failure={choices.failure} />
                  ) : (
                    <NoConnection isAdmin={activeOrg ? canAdminister(activeOrg.role) : false} />
                  )}
                </div>
              ),
              ...(!choices.failure && { secondaryActions: [{ label: 'Schließen', onClick: close }] }),
            }
          : {
              kind: 'form',
              // The phone hides a form's own „Abbrechen“; this one stays there too.
              cancel: false,
              secondaryAction: { variant: 'ghost', label: 'Abbrechen', onClick: close },
              form: connected ? form : loadingForm(!target),
            }
      }
    />
  );
}

/** The fields the opener asks for, so nothing moves when the wholesalers arrive. */
function loadingForm(asksTarget: boolean): EmbeddedFormState {
  const fields = (
    <>
      <LoadingField label={WHOLESALER_LABEL} />
      {asksTarget && (
        <FormPair>
          <LoadingField label={TARGET_LABEL} />
          <LoadingField label={TARGET_KINDS.job} />
        </FormPair>
      )}
    </>
  );
  return {
    kind: 'loading',
    showSecondaryAction: true,
    sections: [{ fields }],
    submit: { label: SUBMIT_LABEL },
  };
}

/** Match the order form. Its footer buttons sit side by side from sm, the two target fields from md. */
function useOrderNoticeHeight(failed: boolean) {
  const footerRow = useMediaQuery('(min-width: 40rem)');
  const fieldRow = useMediaQuery('(min-width: 48rem)');
  const body = fieldRow ? 40.25 : footerRow ? 65.125 : 79.25;
  // A failed read has no footer, so the message holds its space too.
  const footer = footerRow ? 17.25 : 19.25;
  return `calc(var(--spacing) * ${failed ? body + footer : body})`;
}

function NoConnection({ isAdmin }: { isAdmin: boolean }) {
  return (
    <EmptyState
      title="Kein Großhandelszugang eingerichtet"
      reason="Ohne gespeicherten Login öffnet sich hier kein Shop."
      // Only an Admin manages wholesaler logins; Büro learns who does.
      {...(isAdmin
        ? { action: <TextLink href={SETTINGS_PATH}>Einstellungen → Großhändler</TextLink> }
        : {
            nextStep:
              'Ein Admin richtet den Zugang zu deinem Großhändler unter Einstellungen → Großhändler ein.',
          })}
    />
  );
}

function WholesalerField({
  wholesalers,
  value,
  onChange,
  error,
}: {
  wholesalers: readonly Wholesaler[];
  value: string;
  onChange: (key: string) => void;
  error: string | undefined;
}) {
  return (
    <Field density="form" label={WHOLESALER_LABEL} htmlFor={WHOLESALER_FIELD} required error={error}>
      <SearchableSelect
        id={WHOLESALER_FIELD}
        options={wholesalers.map((wholesaler) => ({ value: wholesaler.key, label: wholesaler.name }))}
        value={value}
        onChange={onChange}
        placeholder="Großhändler wählen"
        searchPlaceholder="Großhändler suchen …"
        emptyMessage="Kein Großhändler gefunden."
      />
    </Field>
  );
}

/** What the office chose since the dialog opened. */
type Choice = { wholesalerKey: string | null; kind: Target['kind']; targetId: string; attempted: boolean };
const NOTHING_CHOSEN: Choice = { wholesalerKey: null, kind: 'job', targetId: '', attempted: false };

function useShopForm({
  open,
  wholesalers,
  target,
  locations,
  onOpened,
}: {
  open: boolean;
  wholesalers: readonly Wholesaler[];
  target: Target | undefined;
  locations: readonly Location[];
  onOpened: () => void;
}): EmbeddedFormState {
  const [choice, setChoice] = useState(NOTHING_CHOSEN);
  // Every opening starts blank, also when the opener closed the dialog.
  const [shownOpen, setShownOpen] = useState(open);
  if (shownOpen !== open) {
    setShownOpen(open);
    setChoice(NOTHING_CHOSEN);
  }
  const change = (next: Partial<Choice>) => setChoice((current) => ({ ...current, ...next }));
  const [only, second] = wholesalers;
  const wholesalerKey = choice.wholesalerKey ?? (only && !second ? only.key : '');
  const { kind, id: targetId } = target ?? { kind: choice.kind, id: choice.targetId };
  const errors: Record<string, string | undefined> = {
    [WHOLESALER_FIELD]: wholesalerKey ? undefined : 'Wähle den Großhändler.',
    'ids-shop-target': targetId ? undefined : TARGET_REQUIRED[kind],
  };

  // A complete form posts natively into the new window, then the dialog closes.
  // Closing unmounts the form, and a browser drops the submission of a form
  // no longer in the page, so it submits itself first, still inside the click.
  const submit = (event: FormEvent<HTMLFormElement>) => {
    change({ attempted: true });
    if (focusFirstInvalidField(errors)) return;
    event.currentTarget.submit();
    onOpened();
  };

  const fields = (
    <>
      <WholesalerField
        wholesalers={wholesalers}
        value={wholesalerKey}
        onChange={(key) => change({ wholesalerKey: key })}
        error={choice.attempted ? errors[WHOLESALER_FIELD] : undefined}
      />
      {!target && (
        <OrderTargetFields
          density="form"
          idPrefix="ids-shop"
          label={TARGET_LABEL}
          kind={kind}
          onKindChange={(next) => change({ kind: next, targetId: '' })}
          targetId={targetId}
          onTargetChange={(id) => change({ targetId: id })}
          locations={locations}
          disabled={false}
          error={choice.attempted ? errors['ids-shop-target'] : undefined}
        />
      )}
    </>
  );
  return {
    kind: 'ready',
    sections: [{ fields }],
    onSubmit: submit,
    submit: { label: SUBMIT_LABEL, pending: false },
    post: {
      action: '/api/ids/shop',
      target: '_blank',
      values: { wholesalerKey, targetKind: kind, targetId },
    },
  };
}
