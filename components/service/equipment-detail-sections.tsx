'use client';

import type { ReactElement } from 'react';
import { ExternalLink, History, LinkIcon } from 'lucide-react';
import { FormPair } from '@/components/shared/form-pair';
import { RecordRow } from '@/components/shared/record-rows';
import { SectionTitle } from '@/components/shared/section-title';
import { Button } from '@/components/ui/button';
import { TextLink } from '@/components/ui/text-link';
import {
  EQUIPMENT_CATEGORY_LABELS,
  EQUIPMENT_SUBTYPE_LABELS,
  type EquipmentDetail,
  type EquipmentEvent,
} from '@/lib/installed-equipment/types';
import { formatBerlinDateTime, formatLocalCalendarDay, parseIsoLocalDate } from '@/lib/utils';

const EVENT_LABELS: Readonly<Record<EquipmentDetail['events'][number]['eventType'], string>> = {
  registered: 'Anlage erfasst',
  details_corrected: 'Anlagendaten geändert',
  installation_recorded: 'Installation dokumentiert',
  commissioning_recorded: 'Inbetriebnahme dokumentiert',
  warranty_recorded: 'Gewährleistungsdaten geändert',
  activated: 'Aktiviert',
  inactivated: 'Vorübergehend außer Betrieb genommen',
  removed: 'Entfernt',
  replaced: 'Ersetzt',
  decommissioned: 'Stillgelegt',
  terminal_action_corrected: 'Abschlussaktion korrigiert',
  archived: 'Archiviert',
  archive_restored: 'Aus Archiv wiederhergestellt',
  work_linked: 'Arbeitsbezug hinzugefügt',
  work_unlinked: 'Arbeitsbezug entfernt',
  source_linked: 'Herkunftsnachweis verknüpft',
  document_linked: 'Dokument verknüpft',
  document_unlinked: 'Dokumentverknüpfung entfernt',
  maintenance_plan_carried_over: 'Wartungsplan beim Austausch übertragen',
  maintenance_plan_left: 'Wartungsplan beim Vorgänger belassen',
  maintenance_plan_ended: 'Wartungsplan mit dem Gerät beendet',
  component_carried_over: 'Komponente vom Vorgänger übernommen',
  parent_replaced: 'Übergeordnete Anlage gewechselt',
};

function formatEquipmentDate(value: string | null | undefined): string {
  if (!value) return 'Nicht erfasst';
  const date = parseIsoLocalDate(value);
  return date ? formatLocalCalendarDay(date, 'date') : value;
}

function EquipmentFact({ label, value, testId }: { label: string; value: string | null; testId?: string }) {
  return (
    <dl data-testid={testId}>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="whitespace-pre-wrap">{value || 'Nicht erfasst'}</dd>
    </dl>
  );
}

export function EquipmentDataSection({ item }: { item: EquipmentDetail }) {
  return (
    <>
      <FormPair>
        <EquipmentFact label="Kategorie" value={EQUIPMENT_CATEGORY_LABELS[item.category]} />
        <EquipmentFact
          label="Untertyp"
          value={item.subtype ? EQUIPMENT_SUBTYPE_LABELS[item.subtype] : null}
        />
      </FormPair>
      <FormPair>
        <EquipmentFact label="Hersteller" value={item.manufacturer} testId="equipment-fact-manufacturer" />
        <EquipmentFact label="Modell" value={item.model} />
      </FormPair>
      <FormPair>
        <EquipmentFact label="Position" value={item.locationDetail} />
        {item.sourceNumber ? <EquipmentFact label="Nummer im Altsystem" value={item.sourceNumber} /> : <></>}
      </FormPair>
      <FormPair>
        <EquipmentFact label="Installation" value={formatEquipmentDate(item.installationDate)} />
        <EquipmentFact
          label="Inbetriebnahme"
          value={formatEquipmentDate(item.commissioningDate)}
          testId="equipment-fact-commissioning"
        />
      </FormPair>
      <FormPair>
        <EquipmentFact label="Gewährleistungsgeber" value={item.warrantyProvider} />
        <EquipmentFact
          label="Gewährleistungszeitraum"
          value={
            item.warrantyStartDate || item.warrantyEndDate
              ? `${formatEquipmentDate(item.warrantyStartDate)} bis ${formatEquipmentDate(item.warrantyEndDate)}`
              : null
          }
        />
      </FormPair>
      {item.technicalNotes && <EquipmentFact label="Technische Hinweise" value={item.technicalNotes} />}
    </>
  );
}

/** Events as a timeline, newest first; `origin` names the record an event belongs to when it is not this one. */
export function EquipmentHistoryTimeline<Event extends EquipmentEvent>({
  events,
  origin,
}: {
  events: readonly Event[];
  origin?: (event: Event) => string;
}): ReactElement {
  return (
    <div className="divide-y">
      {events.map((event) => (
        <RecordRow key={event.id} kind="history" date={formatBerlinDateTime(event.effectiveAt)}>
          <span className="font-medium">{EVENT_LABELS[event.eventType]}</span>
          {event.subjectLabel && <> · {event.subjectLabel}</>}
          {origin && <p>{origin(event)}</p>}
          <p className="text-muted-foreground">
            {event.actorName} · erfasst {formatBerlinDateTime(event.recordedAt)}
          </p>
          {event.reason && <p className="whitespace-pre-wrap">{event.reason}</p>}
          {event.links.map((link) =>
            link.href ? (
              <p key={link.id}>
                <TextLink href={link.href}>
                  {link.label} <ExternalLink aria-hidden className="inline size-4" />
                </TextLink>
              </p>
            ) : (
              <p key={link.id} className="text-muted-foreground">
                {link.label}
              </p>
            ),
          )}
        </RecordRow>
      ))}
    </div>
  );
}

export function EquipmentHistorySection({
  events,
  sourceBusy,
  onOpenSource,
  stale,
}: {
  events: EquipmentDetail['events'];
  sourceBusy: boolean;
  onOpenSource: () => void;
  stale: boolean;
}) {
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <SectionTitle as="h2" icon={<History aria-hidden className="size-4" />} className="text-foreground">
          Servicehistorie
        </SectionTitle>
        <Button
          type="button"
          variant="outline"
          size="sm"
          pending={sourceBusy}
          disabled={stale}
          onClick={onOpenSource}
        >
          <LinkIcon aria-hidden />
          Herkunftsnachweis verknüpfen
        </Button>
      </div>
      <p className="text-action text-muted-foreground">
        Strukturierte Änderungen und exakte Bezüge, neueste zuerst.
      </p>
      <EquipmentHistoryTimeline events={events} />
    </>
  );
}
