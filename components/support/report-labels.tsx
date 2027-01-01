import { StatusPill } from '@/components/ui/badge';
import {
  PROBLEM_REPORT_BUCKET_LABELS,
  REPORT_WITHOUT_TEXT,
  UNSCRUBBED_NOTICES,
} from '@/lib/problem-reports/support-messages';
import type { SupportQueueEntry } from '@/lib/problem-reports/types';

// How a report's bucket and its scrubbed copy read in support's queue and on
// a report's page.

/** A report no bucket was chosen for yet. */
export const NOT_SORTED = 'Nicht eingeordnet';

/** Where a support page stands: its area, and the queue every other page leads back to. */
export const SUPPORT_AREA = 'WerkFlow Support';
export const SUPPORT_QUEUE_TITLE = 'Meldungen';
export const SUPPORT_QUEUE_SUBTITLE = 'Die Meldungen aller Organisationen, die älteste zuerst.';
export const SUPPORT_QUEUE_CRUMB = { label: SUPPORT_QUEUE_TITLE, href: '/support' } as const;

/** The words of the page support files a caller's report on. */
export const FILING_PAGE = {
  header: { title: 'Meldung aufnehmen', eyebrow: SUPPORT_AREA, back: SUPPORT_QUEUE_CRUMB },
  intro: 'Für jemanden, der angerufen hat. Die Person sieht die Meldung danach in „Meine Meldungen“.',
  organization: 'Organisation',
  member: 'Wer hat angerufen?',
  memberHint: 'Wähle zuerst die Organisation aus.',
  description: 'Was hat die Person gemeldet?',
  descriptionHint:
    'So genau, wie sie es am Telefon gesagt hat: was sie tun wollte und was stattdessen passiert ist.',
  submit: 'Meldung aufnehmen',
} as const;

/** The words of a report's page that its loading state measures or shows. */
export const REPORT_PAGE = {
  fallback: 'Meldung',
  refresh: 'Meldung aktualisieren',
  facts: 'Angaben vom Gerät',
  original: 'Original',
  openOriginal: 'Original öffnen',
  history: 'Verlauf',
  triage: {
    title: 'Bearbeitung',
    submit: 'Speichern',
    status: 'Status',
    bucket: 'Einordnung',
    assignee: 'Zuständig',
    response: 'Antwort an die Person',
    responseHint:
      'Sie liest das in „Meine Meldungen“, zum Beispiel „Behoben, ab morgen live“ oder warum es so bleibt.',
  },
} as const;

export function BucketBadge({ bucket }: { bucket: SupportQueueEntry['bucket'] }) {
  if (bucket === null) return <span className="text-sm text-muted-foreground">{NOT_SORTED}</span>;
  return (
    <StatusPill domain="problemReportBucket" state={bucket}>
      {PROBLEM_REPORT_BUCKET_LABELS[bucket]}
    </StatusPill>
  );
}

/** The scrubbed copy, or what stands in for it while the report has none. */
export function ScrubbedText({ entry, clamp }: { entry: SupportQueueEntry; clamp?: boolean }) {
  if (entry.scrubState !== 'bereinigt' || entry.scrubbedDescription === null)
    return (
      <span className="text-muted-foreground italic">
        {entry.originalsDeleted
          ? REPORT_WITHOUT_TEXT
          : UNSCRUBBED_NOTICES[entry.scrubState === 'nicht_bereinigbar' ? 'nicht_bereinigbar' : 'ausstehend']}
      </span>
    );
  return <span className={clamp ? 'line-clamp-2' : 'whitespace-pre-wrap'}>{entry.scrubbedDescription}</span>;
}
