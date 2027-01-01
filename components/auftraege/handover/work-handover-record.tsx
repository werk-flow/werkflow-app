import { Fragment, type ReactElement, type ReactNode } from 'react';
import Link from 'next/link';
import { ExternalLink, MapPin, Phone, UserRound } from 'lucide-react';

import { FactLine } from '@/components/shared/fact-line';
import { MetadataFacts } from '@/components/shared/metadata-value-row';
import { section, type RecordGroups } from '@/components/shared/record-groups';
import { Button } from '@/components/ui/button';
import { PRESS_FEEDBACK_CLASS } from '@/components/ui/press-feedback';
import { cn } from '@/lib/utils';
import {
  WORK_HANDOVER_READINESS_LABELS,
  type WorkHandoverTargetSnapshot,
  type WorkHandoverWorkspace,
} from '@/lib/work-handover/types';
import { HANDOVER_WORK_LABELS, RELEASE_WITHDRAWN } from './work-handover-frame';

// What stands around the review. The server page renders it, so the review's script, which every job
// page prefetches, stays without it.

/** The whole review as one named place for the journeys. It adds no box to the page. */
export function WorkHandoverArea({ children }: { children: ReactNode }): ReactElement {
  return (
    <div className="contents" data-testid="work-handover-section">
      {children}
    </div>
  );
}

/** The way to the job or project the handover belongs to. On a phone its sign alone stands in the title bar. */
export function WorkHandoverWorkLink({
  targetType,
  href,
}: {
  targetType: WorkHandoverWorkspace['targetType'];
  href: string;
}): ReactElement {
  return (
    <Button variant="outline" asChild className="max-md:w-11 max-md:border-0 max-md:p-0">
      <Link href={href} prefetch={false}>
        <ExternalLink aria-hidden />
        <span className="max-md:sr-only">{HANDOVER_WORK_LABELS[targetType]}</span>
      </Link>
    </Button>
  );
}

function PhoneNumber({ phone, href }: { phone: string; href: string | null }) {
  if (!href) return phone;
  return (
    <a
      href={href}
      className={cn(
        'rounded-sm font-medium tabular-nums text-primary-text underline-offset-4 hover:underline focus-control',
        PRESS_FEEDBACK_CLASS,
      )}
    >
      {phone}
    </a>
  );
}

function Customer({ snapshot, callHref }: { snapshot: WorkHandoverTargetSnapshot; callHref: string | null }) {
  const { customerName, contactName, contactRole, contactPhone } = snapshot;
  // The contact of a private customer is usually the customer: a second line would repeat the name.
  const contact = [contactName !== customerName && contactName, contactRole].filter(Boolean).join(' · ');
  return (
    <>
      {customerName && <p className="text-base font-semibold wrap-anywhere">{customerName}</p>}
      {contact && (
        <FactLine className="mt-1" icon={UserRound} name="Ansprechpartner">
          {contact}
        </FactLine>
      )}
      {contactPhone && (
        <FactLine className="mt-1" icon={Phone} name="Telefon">
          <PhoneNumber phone={contactPhone} href={callHref} />
        </FactLine>
      )}
    </>
  );
}

function Site({ siteName, siteAddress }: Pick<WorkHandoverTargetSnapshot, 'siteName' | 'siteAddress'>) {
  return (
    <>
      {siteName && <p className="text-action wrap-anywhere">{siteName}</p>}
      {siteAddress && (
        <FactLine className="mt-1" icon={MapPin} name="Adresse">
          {siteAddress}
        </FactLine>
      )}
    </>
  );
}

/** For whom, where, and which release the office last recorded. A fact nobody entered takes no room. */
export function workHandoverFacts(
  { targetSnapshot, packageState, currentReleaseNumber, commercialReadiness }: WorkHandoverWorkspace,
  callHref: string | null,
): NonNullable<RecordGroups['facts']> {
  const { number, customerName, contactName, contactPhone, siteName, siteAddress } = targetSnapshot;
  const facts: [id: string, title: string, content: ReactNode][] = [];
  if (customerName || contactName || contactPhone)
    facts.push(['kunde', 'Kunde', <Customer key="kunde" snapshot={targetSnapshot} callHref={callHref} />]);
  if (siteName || siteAddress)
    facts.push(['einsatzort', 'Einsatzort', <Site key="einsatzort" {...{ siteName, siteAddress }} />]);
  const standing =
    packageState === 'released'
      ? commercialReadiness && WORK_HANDOVER_READINESS_LABELS[commercialReadiness]
      : RELEASE_WITHDRAWN;
  const release = currentReleaseNumber
    ? [`Freigabe ${currentReleaseNumber}`, standing].filter(Boolean).join(' · ')
    : null;
  if (number || release)
    facts.push([
      'uebergabe',
      'Übergabe',
      <Fragment key="uebergabe">
        {number && <MetadataFacts fields={[{ label: 'Nummer', value: number }]} />}
        {release && <p className="mt-1 text-action wrap-anywhere">{release}</p>}
      </Fragment>,
    ]);
  return facts.map((fact) => section(...fact));
}
