'use client';

import Link from 'next/link';
import type { ReactElement } from 'react';
import { ArrowRight, ExternalLink, LinkIcon, MapPin, Phone, Unlink } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { Section } from '@/components/shared/section';
import { TextLink } from '@/components/ui/text-link';
import { ListRow } from '@/components/ui/list-row';
import { setInstalledEquipmentWorkLink } from '@/lib/installed-equipment/actions';
import { EQUIPMENT_IDENTIFIER_TYPE_LABELS, type EquipmentDetail } from '@/lib/installed-equipment/types';
import { caseContactLinks } from '@/lib/service-cases/contact-links';
import type { EquipmentDetailActions } from './use-equipment-detail-actions';

export function EquipmentCustomer({ item, stale }: { item: EquipmentDetail; stale: boolean }) {
  const { phone, route } = caseContactLinks(item, stale);
  return (
    <>
      <TextLink href={`/kunden/${encodeURIComponent(item.clientId)}`} className="font-semibold">
        {item.clientName}
      </TextLink>
      <p>
        <MapPin aria-hidden className="inline size-4" /> {item.siteName}
        <br />
        {route ? <TextLink href={route}>{item.siteAddress}</TextLink> : item.siteAddress}
      </p>
      {!stale && item.contactPhone && item.contactName && <p>Ansprechpartner: {item.contactName}</p>}
      {phone ? (
        <TextLink href={phone}>
          <Phone aria-hidden className="inline size-4" /> {item.contactPhone}
        </TextLink>
      ) : (
        !stale && item.contactPhone
      )}
    </>
  );
}

export function EquipmentIdentifiersSection({ item }: { item: EquipmentDetail }) {
  return item.identifiers.length ? (
    <dl>
      {item.identifiers.map((identifier) => (
        <div key={identifier.id}>
          <dt className="text-xs text-muted-foreground">
            {EQUIPMENT_IDENTIFIER_TYPE_LABELS[identifier.identifierType]}
          </dt>
          <dd>
            {identifier.value}
            {identifier.issuer && ` · ${identifier.issuer}`}
          </dd>
        </div>
      ))}
    </dl>
  ) : (
    <EmptyState
      size="compact"
      title="Keine Kennung erfasst."
      reason="Seriennummer, Zählernummer oder ein anderes Kennzeichen fehlt noch."
      nextStep="Trag sie über „Bearbeiten“ ein, damit die Anlage vor Ort eindeutig ist."
    />
  );
}

export function EquipmentRelations({ item }: { item: EquipmentDetail }) {
  function relation(label: string, related: EquipmentDetail['parent']) {
    return (
      related && (
        <ListRow
          key={related.id}
          asChild
          interactive
          variant="record"
          className="flex items-center justify-between gap-2"
        >
          <Link href={`/service/anlagen/${encodeURIComponent(related.equipmentNumber)}`}>
            <span>
              {label}: {related.name}
            </span>
            <ArrowRight aria-hidden className="size-4 shrink-0" />
          </Link>
        </ListRow>
      )
    );
  }
  return (
    <div className="divide-y">
      {relation('Übergeordnet', item.parent)}
      {item.components.map((component) => relation('Komponente', component))}
      {relation('Vorgänger', item.predecessor)}
      {relation('Nachfolger', item.successor)}
    </div>
  );
}

export function EquipmentWorkLinksSection({
  actions,
  onOpenWorkLink,
}: {
  actions: EquipmentDetailActions;
  onOpenWorkLink: () => void;
}): ReactElement {
  const { busy, item, perform } = actions;
  const workBusy =
    busy.isBusy('work-link') || item.workLinks.some((link) => busy.isBusy(`unlink:${link.id}`));
  // A removed link leaves the list at once. Its scope stays busy until the
  // live read confirms it; a refusal ends the scope and the row returns
  // with the reason.
  const shownWorkLinks = item.workLinks.filter((link) => !busy.isBusy(`unlink:${link.id}`));
  return (
    <Section
      title="Verknüpfte Arbeit"
      action={{
        label: 'Verknüpfen',
        icon: LinkIcon,
        outline: true,
        onClick: onOpenWorkLink,
        disabled: actions.live.isStale,
        pending: workBusy,
      }}
      state={{
        kind: 'ready',
        content:
          shownWorkLinks.length > 0 ? (
            <div className="divide-y">
              {shownWorkLinks.map((link) => (
                <div key={link.id} className="flex items-center gap-1">
                  <ListRow
                    asChild
                    interactive
                    variant="record"
                    className="flex min-w-0 flex-1 items-center gap-2"
                  >
                    <Link href={link.href}>
                      <span>{link.label}</span>
                      <ExternalLink className="size-4 shrink-0" />
                    </Link>
                  </ListRow>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    label={`Verknüpfung ${link.label} entfernen`}
                    disabled={workBusy || actions.live.isStale}
                    onClick={() =>
                      perform(`unlink:${link.id}`, () =>
                        setInstalledEquipmentWorkLink({
                          equipmentId: item.id,
                          expectedVersion: item.version,
                          jobId: link.jobId,
                          projectId: link.projectId,
                          linked: false,
                          reason: 'Verknüpfung entfernt',
                          idempotencyKey: crypto.randomUUID(),
                        }),
                      )
                    }
                  >
                    <Unlink className="size-4" />
                  </Button>
                </div>
              ))}
            </div>
          ) : (
            <EmptyState
              size="compact"
              title="Noch kein Auftrag oder Projekt verknüpft."
              reason="An dieser Anlage lief noch keine Arbeit in WerkFlow."
              nextStep="Verbinde Arbeit über „Verknüpfen“."
            />
          ),
      }}
    />
  );
}
