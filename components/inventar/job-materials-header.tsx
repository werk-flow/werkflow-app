'use client';

import { PackagePlus, Plus } from 'lucide-react';

import { jobSectionHeading } from '@/components/auftraege/shared/job-section-heading';
import { Button } from '@/components/ui/button';
import { InlinePending } from '@/components/ui/inline-pending';
import type { IdsWaitingBasketLink } from '@/lib/ids/basket-schemas';
import { IdsBasketWaitingLines } from './ids-basket-list';
import { IdsShopAction } from './ids-shop-action';
import { materialSelectionIntent } from './lazy-material-selection-dialog';

/** The section heading with the plan and take commands. */
export function jobMaterialsHeader({
  shopTarget,
  waitingIdsBaskets,
  isUpdating,
  lineCount,
  totalCount,
  isAdminOrManager,
  readOnly,
  isPickerLoading,
  hasPickerItems,
  onPlan,
  onTake,
}: {
  /** The job or project a shop basket is for; null where the shop is not offered. */
  shopTarget: { kind: 'job' | 'project'; id: string } | null;
  /** Received IDS baskets for this work, waiting for a takeover; the office's alone. */
  waitingIdsBaskets?: readonly IdsWaitingBasketLink[] | undefined;
  /** A saved change is still settling and no single line carries the indicator. */
  isUpdating: boolean;
  /** Direct and inherited material lines, distinct from the article count. */
  lineCount: number;
  /** The articles over a project and its jobs; a job has none. */
  totalCount: number;
  isAdminOrManager: boolean;
  readOnly: boolean;
  isPickerLoading: boolean;
  /** The stock holds an item, or its read failed and the dialog says so. */
  hasPickerItems: boolean;
  onPlan: () => void;
  onTake: () => void;
}) {
  const hideTake = readOnly || isAdminOrManager;
  return (
    <>
      {jobSectionHeading({
        title: 'Material',
        count: lineCount,
        note: totalCount > 0 ? `${totalCount} zusammengefasste Artikel aus Projekt und Aufträgen` : null,
        action: hideTake
          ? undefined
          : {
              label: isPickerLoading ? 'Material wird geladen…' : 'Aus Lager entnehmen',
              icon: PackagePlus,
              intent: materialSelectionIntent,
              onClick: onTake,
              pending: isPickerLoading,
            },
        children: (
          <>
            {isUpdating && <InlinePending active label="Material wird aktualisiert" />}
            {isAdminOrManager && (
              <Button
                {...materialSelectionIntent}
                variant="ghost"
                size="sm"
                flushStart
                onClick={onPlan}
                disabled={!hasPickerItems}
              >
                <Plus />
                Material planen
              </Button>
            )}
            {isAdminOrManager && !readOnly && (
              <IdsShopAction
                target={shopTarget ?? undefined}
                take={{ onClick: onTake, disabled: !hasPickerItems, pending: isPickerLoading }}
              />
            )}
          </>
        ),
      })}
      {/* Mounted only while a basket waits, so an office job open without one renders nothing more. */}
      {isAdminOrManager && waitingIdsBaskets && waitingIdsBaskets.length > 0 && (
        <IdsBasketWaitingLines baskets={waitingIdsBaskets} />
      )}
    </>
  );
}
