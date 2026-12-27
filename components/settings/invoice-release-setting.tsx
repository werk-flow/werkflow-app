'use client';

import { useRef, useState } from 'react';

import {
  InvoiceReleaseFrame,
  RELEASE_GROUP,
  RELEASE_NOTE_ID,
  RELEASE_READ_GROUP,
} from '@/components/settings/invoice-settings-parts';
import type { FormGroupProps } from '@/components/shared/form-body';
import { useBanner } from '@/components/ui/banner';
import { InlinePending } from '@/components/ui/inline-pending';
import { ListCheckbox } from '@/components/ui/list-checkbox';
import { useServerAction } from '@/hooks/use-server-action';
import { useSettleOnChange } from '@/hooks/use-settle-on-change';
import { describeFailure } from '@werkflow/copy/action-messages';
import { setInvoiceReleaseRequired } from '@/lib/invoices/release-actions';

const MESSAGES: Readonly<Record<string, string>> = {
  organization_changed:
    'Du hast inzwischen die Organisation gewechselt. Lade die Seite neu, bevor du Einstellungen änderst.',
  not_authorized: 'Nur Admins ändern, ob Rechnungen eine Freigabe brauchen.',
  save_failed: 'Die Einstellung konnte nicht gespeichert werden. Bitte versuche es erneut.',
};

/** The banner after a change: on, off, or off with the invoices it returned to drafts. */
function changedMessage(required: boolean, returned: number): string {
  if (required) return 'Rechnungen brauchen jetzt eine Freigabe.';
  if (returned === 0) return 'Rechnungen brauchen keine Freigabe mehr.';
  const drafts =
    returned === 1
      ? 'Eine vorgelegte Rechnung ist wieder ein Entwurf'
      : `${returned} vorgelegte Rechnungen sind wieder Entwürfe`;
  return `Rechnungen brauchen keine Freigabe mehr. ${drafts}.`;
}

type ReleaseProps = { organizationId: string; required: boolean; canEdit: boolean };

/**
 * „Rechnungen brauchen Freigabe“: the Admin turns it on or off, and the
 * change saves at once; Büro reads it. While it is on, it says that turning
 * it off returns the waiting invoices; the list counts them live.
 */
function InvoiceReleaseSetting({ organizationId, required, canEdit }: ReleaseProps) {
  const { showBanner } = useBanner();
  const [failure, setFailure] = useState<string | null>(null);
  const settle = useSettleOnChange(required);
  // The render the save carries in its answer can land before the wait starts: wait from before the call.
  const since = useRef(0);
  const { run, isPending, isSettling } = useServerAction(setInvoiceReleaseRequired, {
    settle: (result) => (result.success ? settle(since.current) : Promise.resolve()),
  });
  const pending = isPending || isSettling;
  const change = async (next: boolean) => {
    setFailure(null);
    since.current = settle.markChange();
    const result = await run({ organizationId, releaseRequired: next }).catch(() => null);
    if (!result?.success) {
      setFailure(describeFailure(result?.error ?? 'save_failed', MESSAGES, MESSAGES.save_failed ?? ''));
      return;
    }
    // The action re-renders the page; the control stays pending until the new value arrives.
    showBanner({ variant: 'success', message: changedMessage(next, result.returned) });
  };
  return (
    <InvoiceReleaseFrame
      required={required}
      pending={<InlinePending active={pending} label="Die Einstellung wird gespeichert" />}
      failure={failure}
      checkbox={
        <ListCheckbox
          checked={required}
          disabled={!canEdit || pending}
          aria-describedby={RELEASE_NOTE_ID}
          onCheckedChange={(checked) => void change(checked === true)}
        />
      }
    />
  );
}

export function releaseGroup({
  organizationId,
  required,
  canEdit,
}: ReleaseProps): FormGroupProps<typeof RELEASE_GROUP.id> {
  const content = (
    <InvoiceReleaseSetting organizationId={organizationId} required={required} canEdit={canEdit} />
  );
  return { ...(canEdit ? RELEASE_GROUP : RELEASE_READ_GROUP), state: { kind: 'read', content } };
}
