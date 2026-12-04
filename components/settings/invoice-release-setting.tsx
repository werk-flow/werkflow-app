'use client';

import { useRef, useState } from 'react';

import { useBanner } from '@/components/ui/banner';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { ErrorText } from '@/components/ui/error-text';
import { InlinePending } from '@/components/ui/inline-pending';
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

/**
 * „Rechnungen brauchen Freigabe“: the Admin turns it on or off, and the
 * change saves at once; Büro reads it. While it is on, it says that turning
 * it off returns the waiting invoices; the list counts them live.
 */
export function InvoiceReleaseSetting({
  organizationId,
  required,
  canEdit,
}: {
  organizationId: string;
  required: boolean;
  canEdit: boolean;
}) {
  const { showBanner } = useBanner();
  const [failure, setFailure] = useState<string | null>(null);
  const settle = useSettleOnChange(required);
  // The render the save carries in its answer can land before the wait starts: wait from before the call.
  const since = useRef(0);
  const { run, isPending, isSettling } = useServerAction(setInvoiceReleaseRequired, {
    settle: (result) => (result.success ? settle(since.current) : Promise.resolve()),
  });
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
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          Freigabe
          <InlinePending active={isPending || isSettling} label="Die Einstellung wird gespeichert" />
        </CardTitle>
        {!canEdit && <CardDescription>Nur Admins ändern diese Einstellung.</CardDescription>}
      </CardHeader>
      <CardContent className="space-y-3">
        <label className="flex items-start gap-2 text-sm">
          <Checkbox
            checked={required}
            disabled={!canEdit || isPending}
            onCheckedChange={(checked) => void change(checked === true)}
          />
          <span className="font-medium">
            Rechnungen brauchen Freigabe
            <span className="block font-normal text-muted-foreground">
              Das Büro bereitet Rechnungen vor und legt sie zur Freigabe vor. Nur Admins stellen sie aus und
              stornieren sie.
              {required && ' Schaltest du die Freigabe aus, werden vorgelegte Rechnungen wieder Entwürfe.'}
            </span>
          </span>
        </label>
        <ErrorText>{failure}</ErrorText>
      </CardContent>
    </Card>
  );
}
