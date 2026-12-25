'use client';

import { ArrowUpRight, CalendarClock, Mail, MapPin, Phone } from 'lucide-react';
import Link from 'next/link';

import { phoneStatus, workState } from '@/components/auftraege/list/unified-auftraege-display';
import { workDate } from '@/components/auftraege/list/work-date';
import { ListResultSkeleton } from '@/components/shared/list-result-frame';
import { ListPreview, ListResultRow } from '@/components/shared/list-rows';
import { Section } from '@/components/shared/section';
import { StaleRegion } from '@/components/shared/stale-region';
import { StatusPill } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { InlinePending } from '@/components/ui/inline-pending';
import { SectionError } from '@/components/ui/section-error';
import { TextLink } from '@/components/ui/text-link';
import { useLiveView } from '@/hooks/use-live-view';
import type { CustomerListItem } from '@/lib/clients/list-page';
import type { CustomerPreview as PreviewData } from '@/lib/clients/preview-read';
import type { ClientFollowUp } from '@/lib/customer-relationships/types';
import { readInBackground } from '@/lib/data/background-read-client';
import { jobDetailHref, projectDetailHref } from '@/lib/jobs/routes';
import { CLIENT_TYPE_LABELS, getJobDisplayTitle, getProjectDisplayTitle } from '@/lib/jobs/types';
import { ContactLines } from './client-contacts-section';
import { ContactLink } from './contact-link';
import { FactLinesSkeleton } from './customer-section-skeletons';
import { DoNotContactNotice } from './do-not-contact-notice';
import { FactLine } from './fact-parts';
import { FollowUpMarkers, followUpDueText } from './follow-up-parts';
import { useCommunicationContactGuard } from './use-communication-contact-guard';

type Guard = ReturnType<typeof useCommunicationContactGuard>;

const WORK_TITLE = 'Aufträge & Projekte';

/** The customer's own address and numbers, which the list row already holds. */
function CustomerFacts({ client, guard }: { client: CustomerListItem; guard: Guard }) {
  const link = (channel: 'phone' | 'email', value: string) => (
    <FactLine icon={channel === 'phone' ? Phone : Mail}>
      <span className="inline-flex flex-wrap items-center gap-1.5">
        <ContactLink
          contactId={null}
          contactName={client.name}
          channel={channel}
          value={value}
          onRequestContact={guard.requestContact}
        />
        <InlinePending active={guard.isCheckingContact(channel)} label="Kontaktvorgaben werden geprüft" />
      </span>
    </FactLine>
  );
  // Hidden while empty: a customer may have neither, and the page's editor asks for them.
  if (!client.address && !client.phone && !client.email) return null;
  return (
    <div className="grid gap-2 text-action">
      {client.address && <FactLine icon={MapPin}>{client.address}</FactLine>}
      {client.phone && link('phone', client.phone)}
      {client.email && link('email', client.email)}
    </div>
  );
}

function NextFollowUp({ followUp }: { followUp: ClientFollowUp }) {
  return (
    <div className="grid justify-items-start gap-1.5 rounded-lg bg-panel px-4 py-3.5 text-action wrap-anywhere">
      <p className="flex items-start gap-2 font-semibold">
        <CalendarClock aria-hidden className="mt-0.5 size-4 shrink-0" />
        Nächster Schritt: {followUp.title}
      </p>
      <FollowUpMarkers followUp={followUp} />
      <p className="text-muted-foreground">
        {[followUpDueText(followUp), followUp.note].filter(Boolean).join(' · ')}
      </p>
      <Button variant="outline" size="sm" className="mt-1.5" asChild>
        <Link href={`/kunden/${followUp.clientId}?followUp=${followUp.id}#nachfassaktionen`}>
          <ArrowUpRight aria-hidden />
          Nachfassaktion öffnen
        </Link>
      </Button>
    </div>
  );
}

function PreviewContacts({
  client,
  preview: { contacts, contactTotal },
  guard,
}: {
  client: CustomerListItem;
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
            <ul className="grid gap-4">
              {contacts.map(({ contact, site }) => (
                <li key={contact.id} className="grid gap-1">
                  <p className="flex items-center gap-1.5 font-semibold wrap-anywhere">
                    {contact.name}
                    <InlinePending
                      active={guard.isCheckingContact(contact.id)}
                      label="Kontaktvorgaben werden geprüft"
                    />
                  </p>
                  <ContactLines contact={contact} site={site} onRequestContact={guard.requestContact} />
                </li>
              ))}
            </ul>
            {contactTotal > contacts.length && (
              <TextLink href={`/kunden/${client.id}#ansprechpartner`}>
                Alle {contactTotal} Ansprechpartner anzeigen
              </TextLink>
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
  const { dateLabel, date, time } = {
    dateLabel: null,
    time: null,
    ...workDate(record, visit ?? undefined, true),
  };
  // Parked work waits on purpose, so its row leaves out how far it is.
  const parked = (job ? record.status : record.statusOverride) === 'geparkt';
  const { pill, source } = parked ? { pill: PARKED, source: null } : workState(record);
  return (
    <ListResultRow
      title={title}
      link={{ href: job ? jobDetailHref(record) : projectDetailHref(record), prefetch: false, title }}
      status={phoneStatus(pill)}
      subtitle={date ? [dateLabel, date, time].filter(Boolean).join(' ') : 'Ohne Termin'}
      meta={[job ? record.jobNumber : record.projectNumber, source].filter(Boolean).join(' · ')}
    />
  );
}

function PreviewWork({
  client,
  preview: { work, workTotal, hasFinishedWork },
}: {
  client: CustomerListItem;
  preview: PreviewData;
}) {
  if (!workTotal)
    return (
      <Section
        title={WORK_TITLE}
        state={{
          kind: 'empty',
          empty: hasFinishedWork
            ? {
                size: 'compact',
                title: 'Keine offenen Aufträge',
                reason: 'Alle Aufträge und Projekte sind im Archiv.',
                done: true,
              }
            : {
                size: 'compact',
                title: 'Keine Aufträge',
                reason: 'Diesem Kunden sind derzeit keine Aufträge oder Projekte zugeordnet.',
                done: true,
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
            <ul className="min-w-0 divide-y">
              {work.map(({ record, visit }) => (
                <li key={record.id}>
                  <PreviewWorkRow record={record} visit={visit} />
                </li>
              ))}
            </ul>
            {workTotal > work.length && (
              <TextLink href={`/kunden/${client.id}#arbeit`}>
                Alle {workTotal} Aufträge & Projekte anzeigen
              </TextLink>
            )}
          </div>
        ),
      }}
    />
  );
}

function PreviewSkeleton() {
  return (
    <>
      <Section title="Ansprechpartner" state={{ kind: 'loading', skeleton: <FactLinesSkeleton /> }} />
      {/* This section always comes, so its heading stands from the start. */}
      <Section
        title={WORK_TITLE}
        state={{
          kind: 'ready',
          content: (
            <div className="divide-y">
              {[0, 1].map((row) => (
                <ListResultSkeleton
                  key={row}
                  status={
                    <StatusPill domain="work" state="not_started">
                      Nicht begonnen
                    </StatusPill>
                  }
                  subtitle="Termin"
                  meta="Nummer"
                />
              ))}
            </div>
          ),
        }}
      />
    </>
  );
}

/** The previews already read on this page, so a second look shows the last one while it reads again. */
export type SeenPreviews = Map<string, PreviewData>;

function PreviewDetails({
  client,
  seen,
  guard,
}: {
  client: CustomerListItem;
  seen: SeenPreviews;
  guard: Guard;
}) {
  const live = useLiveView<PreviewData>({
    tables: [
      'clients',
      'client_contacts',
      'client_sites',
      'client_follow_ups',
      'client_communication_settings',
      'organization_members',
      'profiles',
      'employee_records',
      'personnel_access_lifecycles',
      'personnel_onboarding_requirements',
      'jobs',
      'job_assignments',
      'projects',
      'planning_occurrences',
    ],
    read: async ({ signal }) => {
      const result = await readInBackground(
        'customer-preview',
        { organizationId: client.organizationId, clientId: client.id },
        signal,
      );
      if (!result.success) return { ok: false, error: result.error };
      return { ok: true, data: result.preview, onCommit: () => seen.set(client.id, result.preview) };
    },
  });
  const preview = live.data ?? seen.get(client.id);
  if (!preview)
    return live.isLoading ? (
      <PreviewSkeleton />
    ) : (
      <SectionError title="Die Vorschau konnte nicht geladen werden" onRetry={live.replace} />
    );
  return (
    <StaleRegion stale={live.isStale} onRetry={live.replace} className="grid gap-6">
      {preview.doNotContact && <DoNotContactNotice instruction={preview.doNotContact} />}
      {preview.nextFollowUp && <NextFollowUp followUp={preview.nextFollowUp} />}
      <PreviewContacts client={client} preview={preview} guard={guard} />
      <PreviewWork client={client} preview={preview} />
    </StaleRegion>
  );
}

/** One customer beside the list: who to call, what is due and what is under way. */
function PreviewedCustomer({
  client,
  seen,
  onClose,
}: {
  client: CustomerListItem;
  seen: SeenPreviews;
  onClose: () => void;
}) {
  const guard = useCommunicationContactGuard({ clientId: client.id });
  return (
    <>
      <ListPreview
        title={client.name}
        number={client.customerNumber || '—'}
        href={`/kunden/${client.id}`}
        onClose={onClose}
        meta={CLIENT_TYPE_LABELS[client.clientType]}
        facts={<CustomerFacts client={client} guard={guard} />}
      >
        <PreviewDetails client={client} seen={seen} guard={guard} />
      </ListPreview>
      {guard.dialog}
    </>
  );
}

export function CustomerPreview(props: {
  client: CustomerListItem;
  seen: SeenPreviews;
  onClose: () => void;
}) {
  // A new customer starts a new read: the answer of the one before is dropped with its view.
  return <PreviewedCustomer key={props.client.id} {...props} />;
}
