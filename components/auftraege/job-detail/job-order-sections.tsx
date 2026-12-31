'use client';

import type { ComponentProps } from 'react';

import { StaleRegion } from '@/components/shared/stale-region';
import { useGroupRead } from '@/hooks/use-group-read';
import { WorkChargingBasisSection } from './work-charging-basis-section';
import { WorkOrdersSection } from './work-orders-section';

/**
 * The job page's „Auftragsumfang“: after a failed refresh the last read stays, marked as outdated.
 * The project page renders `WorkOrdersSection` on the server, so the hold lives here. The page keys
 * both sections by their job.
 */
export function JobOrdersSection(props: ComponentProps<typeof WorkOrdersSection>) {
  const failed = props.orders === 'failed' || props.extras === 'failed' || props.skontoTerms === 'failed';
  const { shown, stale } = useGroupRead(failed ? null : props);
  const empty = shown?.orders.length === 0 && !shown.extras;
  // Nothing kept to show as outdated: the section names what failed and shows the rest.
  if (!shown || (stale.stale && empty)) return <WorkOrdersSection {...props} />;
  // Hidden while empty: a wrapper around nothing would still take the column's spacing.
  if (empty) return null;
  return (
    <StaleRegion {...stale} className="space-y-6">
      <WorkOrdersSection {...shown} />
    </StaleRegion>
  );
}

/** The job page's „Abrechnungsgrundlage“, held like the orders above it. */
export function JobChargingBasisSection(props: ComponentProps<typeof WorkChargingBasisSection>) {
  const { shown, stale } = useGroupRead(props.bases === 'failed' ? null : props);
  const empty =
    shown && shown.bases !== 'failed' && shown.bases.versions.length === 0 && shown.order !== 'none';
  if (!shown || (stale.stale && empty)) return <WorkChargingBasisSection {...props} />;
  // Hidden while empty: the section shows nothing for work billed by its order.
  if (empty) return null;
  return (
    <StaleRegion {...stale}>
      <WorkChargingBasisSection {...shown} />
    </StaleRegion>
  );
}
