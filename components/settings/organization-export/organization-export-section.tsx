'use client';

import type { FormEvent } from 'react';

import { Button } from '@/components/ui/button';
import { ErrorText } from '@/components/ui/error-text';
import { InlinePending } from '@/components/ui/inline-pending';
import type { OrganizationExportView } from '@/lib/org-export/view';
import { NoExportsYet, StartExportFrame } from './export-parts';
import { OrganizationExportCard } from './organization-export-card';
import { useExportBuilder } from './use-export-builder';

function StartExportCard({
  onStart,
  isPending,
  error,
}: {
  onStart: () => void;
  isPending: boolean;
  error: string | null;
}) {
  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    onStart();
  };
  return (
    <StartExportFrame>
      <form onSubmit={handleSubmit} className="space-y-2">
        <Button type="submit" disabled={isPending} aria-busy={isPending || undefined}>
          <InlinePending active={isPending} label="Export wird erstellt" />
          Export starten
        </Button>
        <ErrorText>{error}</ErrorText>
      </form>
    </StartExportFrame>
  );
}

/**
 * The Admin's organization export: start an export, then build its parts one
 * request each while the page stays open, and download each part.
 */
export function OrganizationExportSection({ exports }: { exports: OrganizationExportView[] }) {
  const builder = useExportBuilder();
  return (
    <div className="space-y-6">
      <StartExportCard onStart={builder.start} isPending={builder.isRunning} error={builder.startRefusal} />
      {exports.length === 0 ? (
        <NoExportsYet />
      ) : (
        exports.map((organizationExport) => (
          <OrganizationExportCard
            key={organizationExport.id}
            organizationExport={organizationExport}
            isBuilding={builder.isBuilding}
            buildDisabled={builder.isRunning}
            partRefusals={builder.partRefusals}
            onBuild={builder.build}
          />
        ))
      )}
    </div>
  );
}
