import { History, LinkIcon, RefreshCw } from 'lucide-react';
import type { EquipmentDetail } from '@/lib/installed-equipment/types';

export const equipmentBack = { label: 'Anlagen & Geräte', href: '/service/anlagen' };
export const changeState = { label: 'Zustand ändern', icon: RefreshCw, outline: true } as const;

export const historyHeading = {
  title: 'Servicehistorie',
  icon: History,
  note: 'Strukturierte Änderungen und exakte Bezüge, neueste zuerst.',
};
export const linkSource = { label: 'Herkunftsnachweis verknüpfen', icon: LinkIcon, outline: true } as const;

export const noWork = {
  title: 'Noch kein Auftrag oder Projekt verknüpft.',
  reason: 'An dieser Anlage lief noch keine Arbeit in WerkFlow.',
  nextStep: 'Verbinde Arbeit über „Verknüpfen“.',
};
export const noIdentifiers = {
  title: 'Keine Kennung erfasst.',
  reason: 'Seriennummer, Zählernummer oder ein anderes Kennzeichen fehlt noch.',
  nextStep: 'Trag sie über „Bearbeiten“ ein, damit die Anlage vor Ort eindeutig ist.',
};

export function equipmentRecordActions(
  item: Pick<EquipmentDetail, 'state' | 'archivedAt' | 'voidedAt' | 'events'>,
) {
  const canEdit = !item.voidedAt && !item.archivedAt;
  const terminal = item.state === 'replaced' || item.state === 'decommissioned';
  const corrected = new Set(item.events.map((event) => event.correctsEventId));
  return {
    canEdit,
    canReplace: canEdit && (item.state === 'active' || item.state === 'inactive'),
    canToggleArchive: !item.voidedAt && (Boolean(item.archivedAt) || item.state === 'removed' || terminal),
    terminalEvent:
      canEdit && terminal
        ? item.events.find(
            (event) =>
              event.eventType === item.state &&
              event.toState === item.state &&
              event.fromState !== null &&
              !corrected.has(event.id),
          )
        : undefined,
  };
}
