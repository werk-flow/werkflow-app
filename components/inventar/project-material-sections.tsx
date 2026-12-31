'use client';

import { useId } from 'react';

import { RecordRow } from '@/components/shared/record-rows';
import { formatInventoryQuantity } from '@/lib/inventory/types';
import { Badge } from '@/components/ui/badge';
import type { InventoryLocation, ProjectMaterialSummary } from '@/lib/inventory/types';
import { fieldMaterialLine } from './job-material-line-row';
import { officeBookedQuantities, materialQuantityPills } from './material-movement-pill';
import { officeMaterialLine } from './office-material-line';

/** The read-only material lines a project inherits from its jobs. */
export function InheritedJobMaterialGroups({
  groups,
  locations,
  isAdminOrManager,
}: {
  groups: ProjectMaterialSummary['jobGroups'];
  locations: InventoryLocation[];
  isAdminOrManager: boolean;
}) {
  const materialLine = isAdminOrManager ? officeMaterialLine : fieldMaterialLine;
  return (
    <div className="mt-5 space-y-3 border-t pt-4">
      <div>
        <h4 className="text-sm font-semibold">Aus Aufträgen übernommen</h4>
        <p className="mt-1 text-xs text-muted-foreground">
          Diese Positionen gehören zu Aufträgen innerhalb dieses Projekts.
        </p>
      </div>
      {groups.map((group) => (
        <div key={group.jobId} className="border-b py-3 last:border-b-0">
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <Badge variant="outline">{group.jobNumber ? `Auftrag ${group.jobNumber}` : 'Auftrag'}</Badge>
            <span className="text-sm font-medium">{group.jobTitle}</span>
          </div>
          <div className="space-y-2">
            {group.lines.map((line) => materialLine({ line, pending: null, locations, readOnly: true }))}
          </div>
        </div>
      ))}
    </div>
  );
}

/** The per-item totals over a project and its jobs. */
export function ProjectMaterialTotals({
  totals,
  isAdminOrManager,
}: {
  totals: ProjectMaterialSummary['totals'];
  isAdminOrManager: boolean;
}) {
  const titleId = useId();
  return (
    <div className="mt-5 border-t pt-4" role="region" aria-labelledby={titleId}>
      <h4 id={titleId} className="mb-3 text-sm font-semibold">
        Projekt gesamt
      </h4>
      <div className="divide-y">
        {totals.map((total) =>
          isAdminOrManager ? (
            <div key={`${total.itemId}-${total.unit}`} data-row-id={total.itemId}>
              <RecordRow
                kind="line"
                title={total.itemName}
                {...(total.plannedQuantity > 0 && {
                  amount: 'Bedarf ' + formatInventoryQuantity(total.plannedQuantity, total.unit, 3),
                })}
                details={[officeBookedQuantities(total) || null]}
              />
            </div>
          ) : (
            <div
              key={`${total.itemId}-${total.unit}`}
              data-row-id={total.itemId}
              className="py-2 wrap-anywhere"
            >
              <p className="text-sm font-medium">{total.itemName}</p>
              {materialQuantityPills(total)}
            </div>
          ),
        )}
      </div>
    </div>
  );
}
