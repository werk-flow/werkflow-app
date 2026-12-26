'use client';

import { useState, type ReactNode } from 'react';
import { Pencil } from 'lucide-react';

import { RecipientFact, partyName } from '@/components/auftraege/shared/work-billing-parties-facts';
import { lazyWorkBillingPartiesDialog } from '@/components/auftraege/shared/work-billing-parties-lazy-dialog';
import {
  WORK_BILLING_PARTIES_LOAD_FAILED,
  WORK_BILLING_PARTIES_STALE,
  useWorkBillingParties,
} from '@/components/auftraege/shared/use-work-billing-parties';
import type { MetadataField } from '@/components/shared/metadata-section';
import { Button } from '@/components/ui/button';
import { SectionError } from '@/components/ui/section-error';
import type { WorkBillingParties } from '@/lib/billing-parties/types';
import { partyLinks, resolveBillingVersions } from '@/lib/billing-parties/resolve';

/**
 * The request's Auftraggeber and Rechnungsempfänger among its details. A
 * conversion carries a recipient the office chose here to the new work. While
 * the request is open, the pencil changes both. `notice` is a failed read,
 * which never hides the other details.
 */
export function useRequestBilling({
  requestId,
  clientId,
  initialParties,
  isEditable,
  isOutdated,
}: {
  requestId: string;
  clientId: string | null;
  initialParties: WorkBillingParties | undefined;
  isEditable: boolean;
  isOutdated: boolean;
}): { fields: MetadataField[]; notice: ReactNode; dialog: ReactNode } {
  const view = useWorkBillingParties('request', requestId, initialParties);
  const [editing, setEditing] = useState(false);
  const parties = view.data;
  const failure = (title: string) => <SectionError title={title} className="mt-3" onRetry={view.replace} />;
  if (parties === undefined) {
    const notice = view.isLoading ? null : failure(view.error ?? WORK_BILLING_PARTIES_LOAD_FAILED);
    return { fields: [], notice, dialog: null };
  }
  // A request's read names both parties in every version.
  const [current = null] = resolveBillingVersions(parties.versions, null);
  // The customer facts link the request's customer already.
  const links = current ? partyLinks(current, clientId) : null;
  return {
    fields: [
      {
        label: 'Auftraggeber',
        value: current && links && partyName(current.auftraggeber, links.auftraggeber),
      },
      {
        label: 'Rechnung an',
        value: (
          <span className="flex items-start gap-2">
            <span className="min-w-0">
              {current && links ? <RecipientFact current={current} linked={links.recipient} /> : '—'}
            </span>
            {isEditable && parties.hasClient && (
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="-my-2 text-muted-foreground"
                label="Auftraggeber und Rechnungsempfänger ändern"
                onClick={() => setEditing(true)}
                onPointerEnter={lazyWorkBillingPartiesDialog.preload}
                onFocus={lazyWorkBillingPartiesDialog.preload}
                disabled={view.isStale || isOutdated}
              >
                <Pencil />
              </Button>
            )}
          </span>
        ),
      },
    ],
    // A failed refresh keeps the last parties; say so and offer the read again.
    notice: view.isStale ? failure(WORK_BILLING_PARTIES_STALE) : null,
    dialog: (
      <lazyWorkBillingPartiesDialog.Dialog
        open={editing}
        onOpenChange={setEditing}
        kind="request"
        workId={requestId}
        current={current}
        siteId={parties.site?.id ?? null}
        onSaved={view.refresh}
        onReread={view.refresh}
        stale={view.isStale}
      />
    ),
  };
}
