import { Download, Send } from 'lucide-react';
import { ListResultSkeleton } from '@/components/shared/list-result-frame';
import { MetadataFacts } from '@/components/shared/metadata-value-row';
import { RecordPageFrame } from '@/components/shared/record-page-frame';
import { RecordNextStep } from '@/components/shared/record-groups';
import { IconButtonSkeleton } from '@/components/ui/button-skeleton';
import { Skeleton } from '@/components/ui/skeleton';
import { CONTROL_LABELS, MONTHS_BACK } from './month-skeleton';

// Two split bookings also wrap the metadata on a phone.
const split = ['Vorname Nachname', '01.01.2026', '10001 an 8400', '10001 an 8300'].map((text) => (
  <span key={text}>{text}</span>
));
const rows = Array.from({ length: 5 }, (_, i) => (
  <ListResultSkeleton key={i} meta={i === 1 || i === 3 ? split : '…'} />
));

export function HandoverPageSkeleton({ title }: { title: string }) {
  return (
    <RecordPageFrame
      variant="standard"
      back={MONTHS_BACK}
      number={title}
      tools={<IconButtonSkeleton />}
      state={{
        kind: 'ready',
        title,
        badges: (
          <Skeleton>
            <span className="invisible">Bereit zur Übergabe</span>
          </Skeleton>
        ),
        customer: (
          <Skeleton>
            <span className="invisible">Übergabe 1</span>
          </Skeleton>
        ),
        next: {
          region: (
            <RecordNextStep
              step={{
                kind: 'loading',
                title: 'Dateien an die Steuerberatung geben',
                detail: 'Lade die Dateien herunter und schick sie deiner Steuerberatung.',
                secondary: [{ label: 'Als übergeben eintragen', icon: Send }],
                action: { label: 'Dateien herunterladen', icon: Download },
              }}
            />
          ),
        },
        facts: [
          {
            id: 'summen',
            title: 'Kontrollsummen',
            state: {
              kind: 'loading',
              skeleton: (
                <MetadataFacts loading fields={CONTROL_LABELS.map((label) => ({ label, value: '' }))} />
              ),
            },
          },
        ],
        continuation: [
          { id: 'belege', title: 'Belege', count: null, state: { kind: 'loading', skeleton: <>{rows}</> } },
        ],
        history: [
          { id: 'verlauf', title: 'Verlauf', state: { kind: 'loading', skeleton: <ListResultSkeleton /> } },
        ],
      }}
    />
  );
}
