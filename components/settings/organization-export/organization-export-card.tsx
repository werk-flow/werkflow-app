'use client';

import { useState } from 'react';

import { StatusPill } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { InlinePending } from '@/components/ui/inline-pending';
import { useBusyIds } from '@/hooks/use-busy-id';
import { describeFailure } from '@werkflow/copy/action-messages';
import { formatFileSize } from '@/lib/documents/format';
import { loadDocument } from '@/lib/navigation/document-load';
import { downloadOrganizationExportPart } from '@/lib/org-export/actions';
import { ORGANIZATION_EXPORT_MESSAGES } from '@/lib/org-export/messages';
import {
  isBuildable,
  type OrganizationExportPartView,
  type OrganizationExportView,
  type PartState,
} from '@/lib/org-export/view';
import { formatBerlinDateTime, formatGermanDate } from '@/lib/utils';
import { ExportFrame, ExportPartRow } from './export-parts';

const DOWNLOAD_FAILED = 'Der Download konnte nicht vorbereitet werden. Versuche es erneut.';
const PART_FAILED = 'Der Teil konnte nicht erstellt werden. Versuche es erneut.';
const count = new Intl.NumberFormat('de-DE');

function stateBadge(part: OrganizationExportPartView, building: boolean) {
  const state: PartState | 'building' = building ? 'building' : part.state;
  switch (state) {
    case 'ready':
      return (
        <StatusPill domain="exportPart" state="ready">
          Bereit bis {part.expiresAt ? formatGermanDate(part.expiresAt) : ''}
        </StatusPill>
      );
    case 'building':
      return (
        <StatusPill domain="exportPart" state="building">
          Wird erstellt
        </StatusPill>
      );
    case 'failed':
      return (
        <StatusPill domain="exportPart" state="failed">
          Fehlgeschlagen
        </StatusPill>
      );
    case 'expired':
      return (
        <StatusPill domain="exportPart" state="expired">
          Gelöscht
        </StatusPill>
      );
    case 'pending':
      return (
        <StatusPill domain="exportPart" state="pending">
          Ausstehend
        </StatusPill>
      );
  }
}

function filesText({ fileCount, fileBytes }: { fileCount: number; fileBytes: number }): string {
  const files = fileCount === 1 ? '1 Datei' : `${count.format(fileCount)} Dateien`;
  return `${files}, ${formatFileSize(fileBytes)}`;
}

function partTitle(part: OrganizationExportPartView): string {
  const content = part.kind === 'data' ? 'Daten und Dokumentenverzeichnis' : filesText(part);
  return `Teil ${part.partNumber}: ${content}`;
}

/** When an export was started, what it holds and how many of its parts are ready. */
export function exportHeading(organizationExport: OrganizationExportView): {
  title: string;
  description: string;
} {
  const { parts } = organizationExport;
  const readyCount = parts.filter((part) => part.state === 'ready').length;
  return {
    title: `Export vom ${formatBerlinDateTime(organizationExport.requestedAt)}`,
    description: `${filesText(organizationExport)} · ${readyCount} von ${parts.length} Teilen fertig`,
  };
}

function failureText(part: OrganizationExportPartView): string | null {
  if (part.state !== 'failed') return null;
  return describeFailure(
    part.failureReason ?? 'build_failed',
    ORGANIZATION_EXPORT_MESSAGES,
    'Der Teil konnte nicht erstellt werden.',
  );
}

function PartAction({
  part,
  building,
  buildable,
  downloading,
  buildDisabled,
  onDownload,
  onBuild,
}: {
  part: OrganizationExportPartView;
  building: boolean;
  buildable: boolean;
  downloading: boolean;
  buildDisabled: boolean;
  onDownload: () => void;
  onBuild: () => void;
}) {
  if (building) return null;
  if (part.state === 'ready')
    return (
      <Button type="button" variant="outline" size="sm" pending={downloading} onClick={onDownload}>
        Herunterladen
      </Button>
    );
  if (part.state === 'failed' && buildable)
    return (
      <Button type="button" variant="outline" size="sm" disabled={buildDisabled} onClick={onBuild}>
        Erneut versuchen
      </Button>
    );
  return null;
}

/** Downloads a ready part through a signed URL; a refusal stays on its row. */
function usePartDownload() {
  const downloads = useBusyIds();
  const [refusals, setRefusals] = useState<ReadonlyMap<string, string>>(new Map());
  const download = async (partId: string) => {
    setRefusals((current) => new Map([...current].filter(([id]) => id !== partId)));
    const result = await downloads
      .run(partId, () => downloadOrganizationExportPart(partId))
      .catch(() => ({ success: false, error: 'export_download_failed' }) as const);
    if (result.success) {
      loadDocument(result.url);
      return;
    }
    const message = describeFailure(result.error, ORGANIZATION_EXPORT_MESSAGES, DOWNLOAD_FAILED);
    setRefusals((current) => new Map(current).set(partId, message));
  };
  return { download, isDownloading: downloads.isBusy, refusals };
}

/** The parts of one export, each with its state, download and retry. */
export function OrganizationExportParts({
  parts,
  stale,
  isBuilding,
  buildDisabled,
  partRefusals,
  onBuild,
}: {
  parts: OrganizationExportView['parts'];
  stale: boolean;
  isBuilding: (partId: string) => boolean;
  buildDisabled: boolean;
  /** This page's latest refusal code of each part's build. */
  partRefusals: ReadonlyMap<string, string>;
  onBuild: (partIds: readonly string[]) => void;
}) {
  const { download, isDownloading, refusals } = usePartDownload();
  const buildable = (part: OrganizationExportPartView) => isBuildable(part, partRefusals.get(part.id));
  const missing = parts.filter((part) => buildable(part) && !isBuilding(part.id));
  const partError = (part: OrganizationExportPartView) => {
    // Another session can finish a part after this page's build was refused.
    if (part.state === 'ready') return refusals.get(part.id);
    if (part.state === 'expired') return null;
    const refusal = partRefusals.get(part.id);
    return refusal === undefined
      ? failureText(part)
      : describeFailure(refusal, ORGANIZATION_EXPORT_MESSAGES, PART_FAILED);
  };
  return (
    <ExportFrame
      stale={stale}
      rows={parts.map((part) => {
        const building = isBuilding(part.id);
        return (
          <ExportPartRow
            key={part.id}
            title={partTitle(part)}
            status={
              <>
                {stateBadge(part, building)}
                <InlinePending active={building} label={`Teil ${part.partNumber} wird erstellt`} />
              </>
            }
            error={building ? null : partError(part)}
            action={
              <PartAction
                part={part}
                building={building}
                buildable={buildable(part)}
                downloading={isDownloading(part.id)}
                buildDisabled={buildDisabled}
                onDownload={() => void download(part.id)}
                onBuild={() => onBuild([part.id])}
              />
            }
          />
        );
      })}
      missing={
        missing.length > 0 && !buildDisabled
          ? { count: missing.length, onBuild: () => onBuild(missing.map((part) => part.id)) }
          : null
      }
      note={
        parts.some((part) => part.state === 'expired')
          ? 'Gelöschte Teile lassen sich nicht mehr herunterladen. Starte dafür einen neuen Export.'
          : null
      }
    />
  );
}
