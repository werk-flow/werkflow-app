import type { ReactElement } from 'react';

import { useRecordNavigation } from '@/components/shared/record-title';
import { ListPreview, ListResultRow } from '@/components/shared/list-rows';
import { StatusPill } from '@/components/ui/badge';
import { TableCell } from '@/components/ui/table';
import {
  SERVICE_CASE_CHARGE_CONTEXT_LABELS,
  SERVICE_CASE_STATUS_LABELS,
  SERVICE_CASE_URGENCY_LABELS,
  type ServiceCaseListItem,
  type ServiceCaseStatus,
} from '@/lib/service-cases/types';
import { formatBerlinDateTime } from '@/lib/utils';
import { hasLongState, PreviewFacts, PreviewSite } from './service-list-frame';
import { ServicePhoneMeta, ServiceTableRow } from './service-list-rows';
import type { RowPreview } from './use-row-preview';

function serviceCaseHref(caseNumber: string): string {
  return `/service/faelle/${encodeURIComponent(caseNumber)}`;
}

export function CasePill({ status }: { status: ServiceCaseStatus }): ReactElement {
  return (
    <StatusPill domain="serviceCase" state={status}>
      {SERVICE_CASE_STATUS_LABELS[status]}
    </StatusPill>
  );
}

/** The case number, and how many Anlagen the case names. */
function caseIdentity({ caseNumber, equipment }: ServiceCaseListItem): string {
  if (equipment.length === 0) return caseNumber;
  return `${caseNumber} · ${equipment.length} Anlage${equipment.length === 1 ? '' : 'n'}`;
}

export function ServiceCasePhoneRow({ item }: { item: ServiceCaseListItem }): ReactElement {
  const remember = useRecordNavigation();
  const href = serviceCaseHref(item.caseNumber);
  const pill = <CasePill status={item.status} />;
  const ownLine = hasLongState(SERVICE_CASE_STATUS_LABELS[item.status]);
  return (
    <ListResultRow
      title={item.summary}
      link={{ href, title: item.summary, onNavigate: () => remember?.(href, item.summary) }}
      status={ownLine ? null : pill}
      subtitle={`${item.clientName} · ${item.siteName}`}
      meta={
        <ServicePhoneMeta
          identity={`${caseIdentity(item)} · ${SERVICE_CASE_URGENCY_LABELS[item.urgency]}`}
          status={ownLine && pill}
        />
      }
    />
  );
}

export function ServiceCaseTableRow({
  item,
  preview,
}: {
  item: ServiceCaseListItem;
  preview: RowPreview<ServiceCaseListItem>;
}): ReactElement {
  return (
    <ServiceTableRow
      item={item}
      title={item.summary}
      identity={caseIdentity(item)}
      href={serviceCaseHref(item.caseNumber)}
      preview={preview}
    >
      <TableCell>{SERVICE_CASE_URGENCY_LABELS[item.urgency]}</TableCell>
      <TableCell>
        <CasePill status={item.status} />
      </TableCell>
    </ServiceTableRow>
  );
}

export function ServiceCasePreview({
  item,
  onClose,
}: {
  item: ServiceCaseListItem;
  onClose: () => void;
}): ReactElement {
  const job = [item.jobNumber, item.jobTitle].filter(Boolean).join(' · ');
  return (
    <ListPreview
      number={item.caseNumber}
      title={item.summary}
      href={serviceCaseHref(item.caseNumber)}
      onClose={onClose}
      meta={
        <>
          <CasePill status={item.status} />
          <span>Dringlichkeit: {SERVICE_CASE_URGENCY_LABELS[item.urgency]}</span>
        </>
      }
      facts={
        <PreviewSite clientName={item.clientName} siteName={item.siteName} siteAddress={item.siteAddress} />
      }
    >
      <PreviewFacts
        facts={[
          ...item.equipment.map(({ id, equipmentNumber, name }) => ({
            id,
            label: 'Anlage',
            value: `${equipmentNumber} · ${name}`,
          })),
          ...(job ? [{ id: 'job', label: 'Auftrag', value: job }] : []),
          {
            id: 'charge',
            label: 'Kostenkontext',
            value: SERVICE_CASE_CHARGE_CONTEXT_LABELS[item.chargeContext],
          },
          { id: 'updated', label: 'Aktualisiert', value: formatBerlinDateTime(item.updatedAt) },
        ]}
      />
    </ListPreview>
  );
}
