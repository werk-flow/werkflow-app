import { ErrorText } from '@/components/ui/error-text';
import { Input } from '@/components/ui/input';
import { useState, type ReactNode } from 'react';
import { Archive, Check, History, Phone, SquarePen } from 'lucide-react';
import { RecordPage } from '@/components/shared/record-page';
import { RequestStatusBadge } from '@/components/anfragen/request-badges';
import { RecordTitle } from '@/components/shared/record-title';
import { Example, Group } from './foundation-parts';

export function FoundationRecord() {
  const [done, setDone] = useState(false);
  const section = (title: string, content: string) => ({ title, state: { kind: 'ready', content } as const });
  return (
    <Group title="Detailseite" note="Der nächste Schritt steht am Anfang. Der Verlauf steht am Ende.">
      <Example label="Titel beim Öffnen ohne Vorschau">
        <RecordTitle title={null} />
      </Example>
      <RecordPage
        back={{ href: '/anfragen', label: 'Anfragen' }}
        number="AN-101"
        state={{
          kind: 'ready',
          title: done
            ? 'Rückruf'
            : 'Heizkörper im Dachgeschoss bleiben kalt und die Heizung im Treppenhaus verliert über Nacht immer wieder Druck',
          badges: <RequestStatusBadge status={done ? 'geschlossen' : 'offen'} />,
          customer: 'Hausverwaltung Mitte',
          address: 'Musterweg 1, Berlin',
          quick: [{ label: 'Anrufen', href: 'tel:+493023125000', icon: Phone }],
          ...(!done && {
            next: {
              title: 'Rückruf bestätigen',
              action: { label: 'Rückruf erledigt', icon: Check, onClick: () => setDone(true) },
            },
          }),
          facts: section('Kunde', 'Hausverwaltung Mitte'),
          main: section('Details', 'Bitte vor dem Termin anrufen.'),
          side: { afterMain: section('Unterlagen', 'Wartungsbericht') },
          history: section('Verlauf', done ? 'Rückruf bestätigt' : 'Anfrage erfasst'),
        }}
      />
    </Group>
  );
}

/** One specimen for the registry, the layout measurements and their loading counterparts. */
export type RecordExample = 'ready' | 'loading' | 'no-step' | 'waiting' | 'busy' | 'refused';
export function StandardRecord({ example = 'ready' }: { example?: RecordExample }) {
  const loading = example === 'loading';
  const noStep = example === 'no-step';
  const [done, setDone] = useState(false);
  const [failed, setFailed] = useState(example === 'ready');
  const [archived, setArchived] = useState(false);
  const section = (id: string, title: string, content: ReactNode) => ({
    id,
    title,
    state: loading ? ({ kind: 'loading' } as const) : ({ kind: 'ready', content } as const),
  });
  const call = {
    id: 'call',
    label: 'Anrufen',
    icon: Phone,
    href: 'tel:+493023125000',
    accessibleName: 'Hausverwaltung Mitte anrufen',
  };
  const edit = { id: 'edit', label: 'Bearbeiten', icon: SquarePen, href: '#notiz' };
  const finish = { id: 'finish', label: 'Rückruf erledigt', icon: Check, onClick: () => setDone(true) };
  const groups = {
    main: [
      section('details', 'Details', 'Bitte vor dem Termin anrufen.'),
      section('termin', 'Termin', 'Der Termin ist noch offen.'),
    ],
    facts: [
      section('kunde', 'Kunde', 'Hausverwaltung Mitte'),
      section('ort', 'Einsatzort', 'Musterweg 1, Berlin'),
    ],
    side: {
      afterMain: [
        {
          ...section('material', 'Material', ''),
          ...(!loading && {
            count: 0,
            state: {
              kind: 'empty',
              empty: {
                size: 'compact',
                title: 'Noch kein Material',
                reason: 'Für den Rückruf brauchst du kein Material.',
                done: true,
              },
            } as const,
          }),
        },
      ],
      afterFacts: [
        failed && !loading
          ? {
              id: 'dateien',
              title: 'Dokumente',
              state: {
                kind: 'failed',
                message: 'Dokumente konnten nicht geladen werden.',
                retry: () => setFailed(false),
              } as const,
            }
          : section('dateien', 'Dokumente', 'Wartungsbericht'),
      ],
    },
    continuation: [
      section('notiz', 'Notiz', <Input aria-label="Notiz" defaultValue="Rückruf am Vormittag" />),
    ],
    history: [
      section(
        'verlauf',
        'Verlauf',
        archived ? 'Anfrage archiviert' : done ? 'Rückruf bestätigt' : 'Anfrage erfasst',
      ),
    ],
  };
  return (
    <RecordPage
      variant="standard"
      back={{ label: 'Anfragen', href: '/anfragen' }}
      number="AN-101"
      state={
        loading
          ? {
              kind: 'loading',
              badges: true,
              customer: true,
              address: true,
              action: edit,
              menu: true,
              quick: [call],
              next: { action: finish, detail: true },
              ...groups,
            }
          : {
              kind: 'ready',
              title: noStep
                ? 'Heizkörper im Dachgeschoss bleiben kalt und die Heizung im Treppenhaus verliert über Nacht immer wieder Druck'
                : 'Heizkörper im Dachgeschoss bleiben kalt',
              ...(!noStep && { badges: <RequestStatusBadge status={done ? 'geschlossen' : 'offen'} /> }),
              customer: noStep
                ? 'Hausverwaltung Mitte für Wohnanlagen und Gewerbeimmobilien'
                : 'Hausverwaltung Mitte',
              address: 'Musterweg 1, Berlin',
              action: edit,
              menu: [
                {
                  id: 'archive',
                  label: archived ? 'Wiederherstellen' : 'Archivieren',
                  icon: Archive,
                  danger: !archived,
                  onClick: () => setArchived(!archived),
                },
                { id: 'history', label: 'Zum Verlauf', icon: History, href: '#verlauf' },
              ],
              quick: [call],
              ...(!noStep && {
                next:
                  example === 'waiting'
                    ? { kind: 'loading' as const, action: finish, detail: true }
                    : done
                      ? { title: 'Rückruf erledigt', detail: 'Die Anfrage ist abgeschlossen.' }
                      : {
                          title: 'Nächster Schritt: Rückruf bestätigen',
                          detail: 'Kläre, wann du vor Ort sein kannst.',
                          action: { ...finish, pending: example === 'busy' },
                          ...(example === 'refused' && {
                            feedback: (
                              <ErrorText>
                                Der Rückruf konnte nicht gespeichert werden. Versuche es erneut.
                              </ErrorText>
                            ),
                          }),
                        },
              }),
              ...groups,
            }
      }
    />
  );
}
