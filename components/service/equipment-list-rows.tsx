import type { ReactElement } from 'react';

import { useRecordNavigation } from '@/components/shared/record-title';
import { ListPreview, ListResultRow } from '@/components/shared/list-rows';
import { Badge } from '@/components/ui/badge';
import { TableCell } from '@/components/ui/table';
import {
  EQUIPMENT_CATEGORY_LABELS,
  EQUIPMENT_IDENTIFIER_TYPE_LABELS,
  EQUIPMENT_STATE_LABELS,
  EQUIPMENT_SUBTYPE_LABELS,
  type EquipmentListItem,
} from '@/lib/installed-equipment/types';
import type { EquipmentPendingDraft } from './equipment-form-dialog';
import { hasLongState, PreviewFacts, PreviewSite } from './service-list-frame';
import { ServicePhoneMeta, ServiceTableRow } from './service-list-rows';
import type { RowPreview } from './use-row-preview';

export function equipmentHref(equipmentNumber: string): string {
  return `/service/anlagen/${encodeURIComponent(equipmentNumber)}`;
}

export function stateLabel(item: EquipmentListItem): string {
  return item.archivedAt ? 'Archiviert' : EQUIPMENT_STATE_LABELS[item.state];
}

export function equipmentStateBadge(state: string): ReactElement {
  return <Badge variant="muted">{state}</Badge>;
}

export function equipmentIdentity(item: EquipmentListItem): string {
  return `${item.equipmentNumber} · ${EQUIPMENT_CATEGORY_LABELS[item.category]}`;
}

type Make = Pick<EquipmentListItem, 'manufacturer' | 'model'>;

/** The maker over the model, so a long maker never cuts the model off. */
export function MakeAndModel({ manufacturer, model }: Make): ReactElement {
  const first = manufacturer || model || 'Nicht erfasst';
  return (
    <div className="text-muted-foreground">
      <div className="truncate" title={first}>
        {first}
      </div>
      {manufacturer && model && (
        <div className="truncate text-xs" title={model}>
          {model}
        </div>
      )}
    </div>
  );
}

export function EquipmentPhoneRow({
  item,
  state,
  identity,
  href,
}: {
  item: EquipmentPendingDraft;
  state: string;
  identity: string;
  /** Missing while the Anlage is on its way to the server. */
  href?: string;
}): ReactElement {
  const remember = useRecordNavigation();
  const badge = equipmentStateBadge(state);
  const make = [item.manufacturer, item.model].filter(Boolean).join(' · ');
  const meta = <ServicePhoneMeta identity={identity} make={make} status={hasLongState(state) && badge} />;
  const status = hasLongState(state) ? null : badge;
  const subtitle = `${item.clientName} · ${item.siteName}`;
  return href ? (
    <ListResultRow
      title={item.name}
      link={{ href, title: item.name, onNavigate: () => remember?.(href, item.name) }}
      status={status}
      subtitle={subtitle}
      meta={meta}
    />
  ) : (
    <ListResultRow title={item.name} pending status={status} subtitle={subtitle} meta={meta} />
  );
}

export function EquipmentTableRow({
  item,
  preview,
}: {
  item: EquipmentListItem;
  preview: RowPreview<EquipmentListItem>;
}): ReactElement {
  return (
    <ServiceTableRow
      item={item}
      title={item.name}
      identity={equipmentIdentity(item)}
      href={equipmentHref(item.equipmentNumber)}
      preview={preview}
    >
      <TableCell>
        <MakeAndModel manufacturer={item.manufacturer} model={item.model} />
      </TableCell>
      <TableCell>{equipmentStateBadge(stateLabel(item))}</TableCell>
    </ServiceTableRow>
  );
}

export function EquipmentPreview({
  item,
  onClose,
}: {
  item: EquipmentListItem;
  onClose: () => void;
}): ReactElement {
  return (
    <ListPreview
      number={item.equipmentNumber}
      title={item.name}
      href={equipmentHref(item.equipmentNumber)}
      onClose={onClose}
      meta={
        <>
          {equipmentStateBadge(stateLabel(item))}
          <span>{EQUIPMENT_CATEGORY_LABELS[item.category]}</span>
        </>
      }
      facts={
        <PreviewSite clientName={item.clientName} siteName={item.siteName} siteAddress={item.siteAddress} />
      }
    >
      <PreviewFacts
        facts={[
          {
            id: 'subtype',
            label: 'Untertyp',
            value: item.subtype ? EQUIPMENT_SUBTYPE_LABELS[item.subtype] : 'Nicht erfasst',
          },
          { id: 'position', label: 'Position', value: item.locationDetail || 'Nicht erfasst' },
          { id: 'manufacturer', label: 'Hersteller', value: item.manufacturer || 'Nicht erfasst' },
          { id: 'model', label: 'Modell', value: item.model || 'Nicht erfasst' },
          ...item.identifiers.map(({ id, identifierType, value }) => ({
            id,
            label: EQUIPMENT_IDENTIFIER_TYPE_LABELS[identifierType],
            value,
          })),
        ]}
      />
    </ListPreview>
  );
}
