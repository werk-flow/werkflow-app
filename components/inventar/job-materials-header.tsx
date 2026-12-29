'use client';

import { PackagePlus, Plus } from 'lucide-react';

import { jobSectionHeading } from '@/components/auftraege/shared/job-section-heading';
import { Button } from '@/components/ui/button';
import { InlinePending } from '@/components/ui/inline-pending';
import type { IdsWaitingBasketLink } from '@/lib/ids/basket-schemas';
import { IdsBasketWaitingLines } from './ids-basket-list';
import { IdsShopAction } from './ids-shop-action';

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
  inventoryItemCount,
  onPlan,
  onTake,
}: {
  /** The job or project a shop basket is for; null where the shop is not offered. */
  shopTarget: { kind: 'job' | 'project'; id: string } | null;
  /** Received IDS baskets for this work, waiting for a takeover; the office's alone. */
  waitingIdsBaskets?: readonly IdsWaitingBasketLink[] | undefined;
  /** A saved change is still settling and no single line carries the indicator. */
  isUpdating: boolean;
  /** A job's lines; zero on a project, whose note counts the articles of its jobs too. */
  lineCount: number;
  /** The articles over a project and its jobs; a job has none. */
  totalCount: number;
  isAdminOrManager: boolean;
  readOnly: boolean;
  isPickerLoading: boolean;
  inventoryItemCount: number;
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
              onClick: onTake,
              pending: isPickerLoading,
            },
        children: (
          <>
            {isUpdating && <InlinePending active label="Material wird aktualisiert" />}
            {isAdminOrManager && (
              <Button
                variant="ghost"
                size="sm"
                flushStart
                onClick={onPlan}
                // eslint-disable-next-line ui/action-disabled-only-while-pending -- availability: the stock holds no item to plan
                disabled={inventoryItemCount === 0}
              >
                <Plus />
                Material planen
              </Button>
            )}
            {isAdminOrManager && !readOnly && (
              <IdsShopAction
                target={shopTarget ?? undefined}
                take={{ onClick: onTake, disabled: inventoryItemCount === 0, pending: isPickerLoading }}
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
