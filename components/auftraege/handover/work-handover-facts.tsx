import type { ReactElement, ReactNode } from 'react';
import { MapPin, Phone, UserRound, type LucideIcon } from 'lucide-react';

import { phoneHref } from '@/components/on-call/on-call-labels';
import type { RecordGroups } from '@/components/shared/record-groups';
import { WORK_HANDOVER_READINESS_LABELS, type WorkHandoverWorkspace } from '@/lib/work-handover/types';

export type WorkHandoverFacts = NonNullable<RecordGroups['facts']>;

function FactLine({ icon: Icon, children }: { icon: LucideIcon; children: ReactNode }): ReactElement {
  return (
    <div className="flex gap-2 text-action">
      <Icon aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
      <span className="min-w-0">{children}</span>
    </div>
  );
}

function FactPair({ label, children }: { label: string; children: ReactNode }): ReactElement {
  return (
    <div className="flex gap-3">
      <dt className="w-24 shrink-0 text-muted-foreground">{label}</dt>
      <dd className="min-w-0">{children}</dd>
    </div>
  );
}

function CustomerFact({ target }: { target: WorkHandoverWorkspace['targetSnapshot'] }): ReactElement {
  const { customerName, contactName, contactRole, contactPhone } = target;
  return (
    <div className="grid gap-1">
      {customerName && <p className="text-base font-semibold">{customerName}</p>}
      {contactName && contactName !== customerName && (
        <FactLine icon={UserRound}>{[contactName, contactRole].filter(Boolean).join(', ')}</FactLine>
      )}
      {contactPhone && (
        <FactLine icon={Phone}>
          <a href={phoneHref(contactPhone)} className="text-primary-text underline-offset-4 hover:underline">
            {contactPhone}
          </a>
        </FactLine>
      )}
    </div>
  );
}

const fact = (id: string, title: string, content: ReactElement): WorkHandoverFacts[number] => ({
  id,
  title,
  state: { kind: 'ready', content },
});

/**
 * Whom the work was for, where, and which release counts. The server page builds the facts, so the
 * review's script, which every job page prefetches, stays without them.
 */
export function workHandoverFacts({
  targetType,
  targetSnapshot,
  packageState,
  currentReleaseNumber,
  commercialReadiness,
}: WorkHandoverWorkspace): WorkHandoverFacts {
  const { number, customerName, contactName, contactPhone, siteName, siteAddress } = targetSnapshot;
  return [
    ...(customerName || contactName || contactPhone
      ? [fact('kunde', 'Kunde', <CustomerFact target={targetSnapshot} />)]
      : []),
    ...(siteName || siteAddress
      ? [
          fact(
            'einsatzort',
            'Einsatzort',
            <div className="grid gap-1">
              {siteName && siteName !== siteAddress && <p className="text-action">{siteName}</p>}
              {siteAddress && <FactLine icon={MapPin}>{siteAddress}</FactLine>}
            </div>,
          ),
        ]
      : []),
    ...(number || currentReleaseNumber
      ? [
          fact(
            'arbeit',
            targetType === 'job' ? 'Auftrag' : 'Projekt',
            <dl className="grid gap-1.5 text-action">
              {number && <FactPair label="Nummer">{number}</FactPair>}
              {currentReleaseNumber && (
                <FactPair label="Freigabe">
                  {currentReleaseNumber}
                  {/* While the release stands, the next step says what it is ready for. */}
                  {packageState !== 'released' &&
                    commercialReadiness &&
                    ` · ${WORK_HANDOVER_READINESS_LABELS[commercialReadiness]}`}
                </FactPair>
              )}
            </dl>,
          ),
        ]
      : []),
  ];
}
