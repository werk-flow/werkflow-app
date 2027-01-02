'use client';

import { ArrowUpRight, CalendarClock, Mail, MapPin, Phone } from 'lucide-react';
import Link from 'next/link';

import { jobDate } from '@/components/auftraege/list/job-date';
import {
  phoneStatus,
  phoneSummary,
  projectDates,
} from '@/components/auftraege/list/unified-auftraege-display';
import { FactLine } from '@/components/shared/fact-line';
import { ListResultSkeleton } from '@/components/shared/list-result-frame';
import { ListPreview, ListResultRow } from '@/components/shared/list-rows';
import { Section } from '@/components/shared/section';
import { StaleRegion } from '@/components/shared/stale-region';
import { StatusPill } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { SectionError } from '@/components/ui/section-error';
import { TextLink } from '@/components/ui/text-link';
import { useLiveView } from '@/hooks/use-live-view';
import type { CustomerListItem } from '@/lib/clients/list-page';
import type { CustomerPreview as PreviewData } from '@/lib/clients/preview-read';
import type { DueFollowUp } from '@/lib/customer-relationships/types';
import { readInBackground } from '@/lib/data/background-read-client';
import { jobDetailHref, projectDetailHref } from '@/lib/jobs/routes';
import { CLIENT_TYPE_LABELS, getJobDisplayTitle, getProjectDisplayTitle } from '@/lib/jobs/types';
import { ContactLines } from './client-contacts-section';
import { ContactLink } from './contact-link';
import { DoNotContactNotice } from './do-not-contact-notice';
import { CheckedContact, FACT_LINES, FactItem, FactList } from './fact-parts';
import { FollowUpMarkers, followUpDueText } from './follow-ups-section';
import { useCommunicationContactGuard } from './use-communication-contact-guard';

type Guard = ReturnType<typeof useCommunicationContactGuard>;

const WORK_TITLE = 'Aufträge & Projekte';

/** The customer's own address and numbers, which the list row already holds. */
function CustomerFacts({ client, guard }: { client: CustomerListItem; guard: Guard }) {
  const line = (channel: 'phone' | 'email', value: string) => (
    <FactLine icon={channel === 'phone' ? Phone : Mail} name={channel === 'phone' ? 'Telefon' : 'E-Mail'}>
      <CheckedContact inline checking={guard.isCheckingContact(channel)}>
        <ContactLink
          contactId={null}
          contactName={client.name}
          channel={channel}
          value={value}
          onRequestContact={guard.requestContact}
        />
      </CheckedContact>
    </FactLine>
  );
  // Hidden while empty: a customer may have neither, and the page's editor asks for them.
  if (!client.address && !client.phone && !client.email) return null;
  return (
    <div className="grid gap-2">
      {client.address && (
        <FactLine icon={MapPin} name="Adresse">
          {client.address}
        </FactLine>
      )}
      {client.phone && line('phone', client.phone)}
      {client.email && line('email', client.email)}
    </div>
  );
}

function NextFollowUp({ clientId, followUp }: { clientId: string; followUp: DueFollowUp }) {
  return (
    <div className="grid justify-items-start gap-1.5 rounded-lg bg-panel px-4 py-3.5 text-action wrap-anywhere">
      <p className="flex items-start gap-2 font-semibold">
        <CalendarClock aria-hidden className="mt-0.5 size-4 shrink-0" />
        Nächster Schritt: {followUp.title}
      </p>
      <FollowUpMarkers followUp={followUp} />
      <p className="text-muted-foreground">{followUpDueText(followUp)}</p>
      {followUp.note && <p className="text-muted-foreground">{followUp.note}</p>}
      <Button variant="outline" size="sm" className="mt-1.5" asChild>
        <Link href={`/kunden/${clientId}?followUp=${followUp.id}#nachfassaktionen`}>
          <ArrowUpRight aria-hidden />
          Nachfassaktion öffnen
        </Link>
      </Button>
    </div>
  );
}

function PreviewContacts({
  clientId,
  preview: { contacts, contactTotal },
  guard,
}: {
  clientId: string;
  preview: PreviewData;
  guard: Guard;
}) {
  // Hidden while empty: a private customer is its own contact, with its numbers above.
  if (!contactTotal) return null;
  return (
    <Section
      title="Ansprechpartner"
      count={contactTotal}
      state={{
        kind: 'ready',
        content: (
          <div className="grid gap-4 text-action">
            <FactList>
              {contacts.map(({ contact, site }) => (
                <FactItem key={contact.id}>
                  <p className="font-semibold wrap-anywhere">
                    <CheckedContact inline checking={guard.isCheckingContact(contact.id)}>
                      {contact.name}
                    </CheckedContact>
                  </p>
                  <ContactLines contact={contact} site={site} onRequestContact={guard.requestContact} />
                </FactItem>
              ))}
            </FactList>
            {contactTotal > contacts.length && (
              <p>
                <TextLink href={`/kunden/${clientId}#ansprechpartner`}>
                  Alle {contactTotal} Ansprechpartner anzeigen
                </TextLink>
              </p>
            )}
          </div>
        ),
      }}
    />
  );
}

const PARKED = (
  <StatusPill domain="job" state="geparkt">
    Geparkt
  </StatusPill>
);

/** The pane is as narrow as a phone, so its work reads in the phone's rows. */
function PreviewWorkRow({ record, visit }: PreviewData['work'][number]) {
  const job = 'jobNumber' in record;
  const title = job ? getJobDisplayTitle(record) : getProjectDisplayTitle(record);
  const date = job ? jobDate({ job: record, visit: visit ?? undefined }) : projectDates(record);
  // Parked work waits on purpose, so its row leaves out how far it is.
  const parked = (job ? record.status : record.statusOverride) === 'geparkt';
  const { status, meta } = phoneSummary(record, date ?? 'Ohne Termin');
  return (
    <ListResultRow
      title={title}
      link={{ href: job ? jobDetailHref(record) : projectDetailHref(record), prefetch: false, title }}
      status={parked ? phoneStatus(PARKED) : status}
      meta={meta}
    />
  );
}

function PreviewWork({
  clientId,
  preview: { work, workTotal, hasFinishedWork },
}: {
  clientId: string;
  preview: PreviewData;
}) {
  if (!workTotal)
    return (
      <Section
        title={WORK_TITLE}
        state={{
          kind: 'empty',
          empty: {
            size: 'compact',
            done: true,
            ...(hasFinishedWork
              ? {
                  title: 'Keine offenen Aufträge',
                  reason: 'Alle Aufträge und Projekte sind im Archiv.',
                }
              : {
                  title: 'Keine Aufträge',
                  reason: 'Diesem Kunden sind derzeit keine Aufträge oder Projekte zugeordnet.',
                }),
          },
        }}
      />
    );
  return (
    <Section
      title={WORK_TITLE}
      count={workTotal}
      state={{
        kind: 'ready',
        content: (
          <div className="grid gap-3 text-action">
            <ul className="-mt-2 min-w-0 divide-y">
              {work.map(({ record, visit }) => (
                <li key={record.id}>
                  <PreviewWorkRow record={record} visit={visit} />
                </li>
              ))}
            </ul>
            {workTotal > work.length && (
              <p>
                <TextLink href={`/kunden/${clientId}#arbeit`}>
                  Alle {workTotal} Aufträge & Projekte anzeigen
                </TextLink>
              </p>
            )}
          </div>
        ),
      }}
    />
  );
}

function DetailsSkeleton() {
  return (
    <>
      <Section title="Ansprechpartner" count={null} state={{ kind: 'loading', skeleton: FACT_LINES }} />
      <Section
        title={WORK_TITLE}
        count={null}
        state={{
          kind: 'loading',
          skeleton: (
            <div className="-mt-2 divide-y">
              {[0, 1].map((row) => (
                <ListResultSkeleton
                  key={row}
                  status={<span className="h-5 w-16" />}
                  meta={<span className="h-4" />}
                />
              ))}
            </div>
          ),
        }}
      />
    </>
  );
}

function CustomerPreviewDetails({ client, guard }: { client: CustomerListItem; guard: Guard }) {
  const view = useLiveView<PreviewData>({
    tables: [
      'clients',
      'client_contacts',
      'client_sites',
      'client_follow_ups',
      'client_communication_settings',
      'jobs',
      'job_assignments',
      'projects',
      'planning_occurrences',
      'profile_signals',
      // Who may read it and own a follow-up, checked by the server with each read.
      'employee_records',
      'organization_members',
      'personnel_access_lifecycles',
      'personnel_onboarding_requirements',
    ],
    read: async ({ signal }) => {
      const result = await readInBackground('customer-preview', { clientId: client.id }, signal);
      return result.success ? { ok: true, data: result.preview } : { ok: false };
    },
  });
  const preview = view.data;
  if (!preview)
    return view.isLoading ? (
      <DetailsSkeleton />
    ) : (
      <SectionError
        title="Ansprechpartner, offene Aufträge und Projekte sowie Nachfassaktionen konnten nicht geladen werden"
        onRetry={view.replace}
      />
    );
  return (
    <StaleRegion stale={view.isStale} onRetry={view.replace} className="grid gap-6">
      {preview.doNotContact && <DoNotContactNotice instruction={preview.doNotContact} />}
      {preview.nextFollowUp && <NextFollowUp clientId={client.id} followUp={preview.nextFollowUp} />}
      <PreviewContacts clientId={client.id} preview={preview} guard={guard} />
      <PreviewWork clientId={client.id} preview={preview} />
    </StaleRegion>
  );
}

/** One customer beside the list: whom to call, what is due and what is under way. */
export default function CustomerPreview({
  client,
  archived,
  outdated,
  onClose,
}: {
  client: CustomerListItem;
  archived: boolean;
  /** The list's retry while its rows, and so these facts, may be outdated. */
  outdated: (() => Promise<void>) | undefined;
  onClose: () => void;
}) {
  const guard = useCommunicationContactGuard({ clientId: client.id });
  const facts = <CustomerFacts client={client} guard={guard} />;
  return (
    <>
      <ListPreview
        title={client.name}
        number={client.customerNumber || 'Ohne Nummer'}
        href={`/kunden/${client.id}`}
        onClose={onClose}
        meta={
          <>
            {archived && (
              <StatusPill domain="archive" state="archived">
                Archiviert
              </StatusPill>
            )}
            {CLIENT_TYPE_LABELS[client.clientType]}
          </>
        }
        facts={
          outdated ? (
            <StaleRegion stale notice={null} onRetry={outdated}>
              {facts}
            </StaleRegion>
          ) : (
            facts
          )
        }
      >
        <CustomerPreviewDetails client={client} guard={guard} />
      </ListPreview>
      {guard.dialog}
    </>
  );
}
