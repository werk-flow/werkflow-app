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
import { ServiceTableRow } from './service-list-rows';
import type { RowPreview } from './use-row-preview';

export function equipmentHref(equipmentNumber: string): string {
  return `/service/anlagen/${encodeURIComponent(equipmentNumber)}`;
}

export function stateLabel(item: EquipmentListItem): string {
  return item.archivedAt ? 'Archiviert' : EQUIPMENT_STATE_LABELS[item.state];
}

/** The state in the table's narrow last column, where the longest one takes two lines. No component: one render less in every row. */
export function equipmentStateBadge(state: string): ReactElement {
  return (
    <Badge variant="muted" className="shrink whitespace-normal">
      {state}
    </Badge>
  );
}

export function equipmentIdentity(item: EquipmentListItem): string {
  return `${item.equipmentNumber} · ${EQUIPMENT_CATEGORY_LABELS[item.category]}`;
}

type Make = Pick<EquipmentListItem, 'manufacturer' | 'model'>;

/** The maker over the model, so a long maker never cuts the model off. */
export function MakeAndModel({ manufacturer, model }: Make): ReactElement {
  const first = manufacturer || model || 'Nicht erfasst';
  return (
    <div className="min-w-0 text-muted-foreground">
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
  const badge = <Badge variant="muted">{state}</Badge>;
  const make = [item.manufacturer, item.model].filter(Boolean).join(' · ');
  return (
    <ListResultRow
      title={item.name}
      {...(href
        ? { link: { href, title: item.name, onNavigate: () => remember?.(href, item.name) } }
        : { pending: true })}
      status={hasLongState(state) ? null : badge}
      subtitle={`${item.clientName} · ${item.siteName}`}
      meta={
        <div className="min-w-0 space-y-0.5 wrap-anywhere">
          <p className="tabular-nums">{identity}</p>
          {make && <p>{make}</p>}
          {hasLongState(state) && badge}
        </div>
      }
    />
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
        <MakeAndModel {...item} />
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
          <Badge variant="muted">{stateLabel(item)}</Badge>
          <span>{EQUIPMENT_CATEGORY_LABELS[item.category]}</span>
        </>
      }
      facts={<PreviewSite {...item} />}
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
