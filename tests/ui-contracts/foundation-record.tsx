import { ErrorText } from '@/components/ui/error-text';
import { Input } from '@/components/ui/input';
import { useState, type ReactNode } from 'react';
import {
  Archive,
  ArrowRightLeft,
  ArrowRight,
  ExternalLink,
  Link,
  Unlink,
  Replace,
  Check,
  History,
  Link2,
  Mail,
  Navigation,
  Phone,
  SquarePen,
  Stamp,
  Upload,
} from 'lucide-react';
import { FactLine } from '@/components/shared/fact-line';
import { MetadataSection } from '@/components/shared/metadata-section';
import { MaterialMarker } from '@/components/shared/material-marker';
import { ReadinessStrip, RecordRow } from '@/components/shared/record-rows';
import { Marker } from '@/components/ui/marker';
import { StatusPill } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { holdWrite } from './held-write-boundary';
import { FormBody } from '@/components/shared/form-body';
import { Field } from '@/components/ui/field';
import { RecordPage } from '@/components/shared/record-page';
import { RequestStatusBadge } from '@/components/anfragen/request-badges';
import { Section } from '@/components/shared/section';
import { RecordTitle } from '@/components/shared/record-title';
import { Example, Group } from './foundation-parts';

export function FoundationRecord() {
  const [done, setDone] = useState(false);
  const [entry, setEntry] = useState('Anfrage erfasst');
  const section = (title: string, content: ReactNode) => ({
    title,
    state: { kind: 'ready', content } as const,
  });
  return (
    <Group title="Detailseite" note="Der nächste Schritt steht am Anfang. Der Verlauf steht am Ende.">
      <Example label="Anlagen">
        <div className="flex items-center gap-2">
          <Replace aria-hidden className="size-4" />
          <Link aria-hidden className="size-4" />
          <Unlink aria-hidden className="size-4" />
          <ExternalLink aria-hidden className="size-4" />
          <ArrowRight aria-hidden className="size-4" />
        </div>
      </Example>
      <Example label="Titel beim Öffnen ohne Vorschau">
        <RecordTitle title={null} />
      </Example>
      <Example label="Zwei gleich wichtige Schritte und eine Zeile mit eigenem Schritt">
        <Section
          title="Versand"
          count={1}
          actions={[
            {
              label: 'Als manuell versendet markieren',
              icon: Stamp,
              outline: true,
              onClick: () => undefined,
            },
            { label: 'Per E-Mail senden', icon: Mail, outline: true, onClick: () => undefined },
          ]}
          state={{
            kind: 'ready',
            content: (
              <RecordRow
                kind="dated"
                date="12.12.2026"
                time="08:00"
                title="E-Mail an rechnung@example.com"
                meta="Anna Beispiel"
                status={
                  <StatusPill domain="delivery" state="failed">
                    Fehlgeschlagen
                  </StatusPill>
                }
                below="Die Adresse hat die E-Mail abgelehnt."
                action={
                  <Button size="sm" variant="outline">
                    Erneut senden
                  </Button>
                }
              />
            ),
          }}
        />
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
          quick: [
            { label: 'Anrufen', href: 'tel:+493023125000', icon: Phone },
            { label: 'Route', href: '#route', icon: Navigation },
          ],
          ...(!done && {
            next: {
              title: 'Rückruf bestätigen',
              action: { label: 'Rückruf erledigt', icon: Check, onClick: () => setDone(true) },
              secondary: [
                { label: 'Umwandeln', icon: ArrowRightLeft, onClick: () => setEntry('Umgewandelt') },
                { label: 'Zu Arbeit hinzufügen', icon: Link2, onClick: () => setEntry('Hinzugefügt') },
              ],
            },
          }),
          facts: section(
            'Kunde',
            <>
              <p>Hausverwaltung Mitte</p>
              <FactLine className="mt-1" icon={Phone} name="Telefon">
                030 23125000
              </FactLine>
            </>,
          ),
          main: section('Details', 'Bitte vor dem Termin anrufen.'),
          side: {
            afterMain: section(
              'Unterlagen',
              <Button variant="outline" size="sm" onClick={() => setEntry('Wartungsbericht hochgeladen')}>
                <Upload aria-hidden />
                Hochladen
              </Button>,
            ),
          },
          history: section('Verlauf', done ? 'Rückruf bestätigt' : entry),
        }}
      />
    </Group>
  );
}

const PHOTO =
  'data:image/svg+xml;utf8,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360"><rect width="640" height="360" fill="gray"/></svg>',
  );

/** A record outside the app shell: it names its area, reads itself again, and its step holds the form it works on. */
export function StandaloneRecord() {
  const [note, setNote] = useState('Rückruf am Vormittag');
  const [saved, setSaved] = useState(note);
  return (
    <RecordPage
      variant="standard"
      eyebrow="Werkstatt"
      back={{ label: 'Anfragen', href: '/anfragen' }}
      fallback="Anfrage"
      refresh="Anfrage aktualisieren"
      state={{
        kind: 'ready',
        title: 'Heizkörper im Dachgeschoss bleiben kalt',
        customer: 'Hausverwaltung Mitte',
        next: {
          title: 'Anfrage',
          content: (
            <>
              <p>Bitte vor dem Termin anrufen.</p>
              <FormBody
                state={{
                  kind: 'ready',
                  sections: [
                    {
                      title: 'Bearbeitung',
                      fields: (
                        <Field density="form" label="Antwort" htmlFor="grundlagen-antwort">
                          <Input value={note} onChange={(event) => setNote(event.target.value)} />
                        </Field>
                      ),
                    },
                  ],
                  onSubmit: (event) => {
                    event.preventDefault();
                    setSaved(note);
                  },
                  submit: { label: 'Speichern', pending: false },
                }}
              />
            </>
          ),
        },
        main: [
          { id: 'foto', image: { src: PHOTO, alt: 'Foto zur Anfrage' } },
          {
            id: 'eingang',
            title: 'Eingang',
            stacked: true,
            state: {
              kind: 'ready',
              content: (
                <>
                  <p>Gemeldet von Anna Beispiel.</p>
                  <p>Gespeicherte Antwort: {saved}</p>
                </>
              ),
            },
          },
        ],
      }}
    />
  );
}

/** One specimen for the registry and the layout measurements. */
export type RecordExample = 'ready' | 'refused' | 'field-types' | 'card-fields';
const CONTROLS = {
  Datum: ['date', '2026-12-12'],
  Uhrzeit: ['time', '08:00'],
  Art: ['select', 'heizung'],
} as const;

function RecordFacts({ allTypes }: { allTypes: boolean }) {
  const [name, setName] = useState('Anna Beispiel');
  const [contact, setContact] = useState('Vormittags');
  const field = (label: string, value: string, save: (value: string) => void) => ({
    label,
    value,
    editableConfig: {
      type: 'text' as const,
      currentValue: value,
      onSave: async (next: string) => {
        if (await holdWrite('metadata', next)) throw new Error('refused');
        save(next);
      },
    },
  });
  return (
    <MetadataSection
      variant="compact"
      isEditable
      fields={[
        field('Name', name, setName),
        field('Erreichbar', contact, setContact),
        { label: 'Telefon', value: null },
        ...(allTypes
          ? Object.entries(CONTROLS).map(([label, [type, currentValue]]) => ({
              label,
              value: currentValue,
              editableConfig: {
                type,
                currentValue,
                onSave: () => Promise.resolve(),
                options: [{ value: 'heizung', label: 'Heizung' }],
              },
            }))
          : []),
      ]}
    />
  );
}

/** Editable facts as a card, as the app's records show them: a date, a duration, and a select long enough for its search. */
function CardFacts() {
  const field = (label: string, type: 'date' | 'duration' | 'select', currentValue: string) => ({
    label,
    value: currentValue,
    editableConfig: {
      type,
      currentValue,
      onSave: () => Promise.resolve(),
      options: Array.from({ length: 9 }, (_, index) => ({
        value: `Kolonne ${index + 1}`,
        label: `Kolonne ${index + 1}`,
      })),
    },
  });
  return (
    <MetadataSection
      isEditable
      fields={[
        field('Eintritt', 'date', '2026-12-10'),
        field('Dauer', 'duration', '2'),
        field('Kolonne', 'select', 'Kolonne 3'),
      ]}
    />
  );
}

function Visits() {
  return (
    <div className="divide-y">
      <RecordRow
        kind="dated"
        date="12.12.2026"
        time="08:00 – 09:00"
        title="Heizung warten"
        meta="Anna Beispiel"
        link={{ href: '#notiz' }}
        status={
          <StatusPill domain="job" state="fertig">
            Erledigt
          </StatusPill>
        }
      />
      <RecordRow
        kind="dated"
        date={null}
        title="Heizungsanlage"
        meta="Noch niemand"
        status={<Marker name="undated">Ohne Termin</Marker>}
      />
    </div>
  );
}

function Materials() {
  return (
    <div className="divide-y">
      <RecordRow
        kind="quantity"
        title="Kupferrohr"
        quantity="12 m"
        status={<MaterialMarker name="reserved">Reserviert</MaterialMarker>}
      />
      <RecordRow
        kind="quantity"
        title="Heizkörper"
        quantity="2 Stück"
        status={<MaterialMarker name="ordered">Bestellt</MaterialMarker>}
      />
    </div>
  );
}

export function StandardRecord({ example = 'ready' }: { example?: RecordExample }) {
  const [done, setDone] = useState(false);
  const [failed, setFailed] = useState(example === 'refused');
  const [archived, setArchived] = useState(false);
  const section = (id: string, title: string, content: ReactNode) => ({
    id,
    title,
    state: { kind: 'ready', content } as const,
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
  const card = example === 'card-fields';
  const history = (
    <RecordRow kind="history" date="12.12.2026">
      {archived ? 'Anfrage archiviert' : done ? 'Rückruf bestätigt' : 'Anfrage erfasst'}
    </RecordRow>
  );
  const files = (
    <RecordRow
      kind="file"
      icon="document"
      title="Wartungsbericht"
      link={{ href: '#notiz' }}
      meta="PDF · 12.12.2026"
      actions={
        <Button variant="ghost" size="icon" label="Zum Verlauf" asChild>
          <a href="#verlauf">
            <History />
          </a>
        </Button>
      }
    />
  );
  const checks = (
    <>
      <ReadinessStrip families={['done', 'done', 'waiting']}>2 von 3 erfüllt</ReadinessStrip>
      Bitte vor dem Termin anrufen.
    </>
  );
  const groups = {
    main: [
      section('details', 'Details', card ? <CardFacts /> : checks),
      section('termin', 'Termin', <Visits />),
    ],
    facts: [
      section(
        'kunde',
        'Kunde',
        <>
          <p className="text-base font-semibold">Hausverwaltung Mitte</p>
          <a className="inline-flex items-center gap-2 text-primary-text" href={call.href}>
            <Phone aria-hidden className="size-4" />
            030 2312 5000
          </a>
          <RecordFacts allTypes={card || example === 'field-types'} />
        </>,
      ),
      section('ort', 'Einsatzort', 'Musterweg 1, Berlin'),
    ],
    side: {
      afterMain: [
        {
          ...section('material', 'Material', <Materials />),
          ...(example === 'refused' && {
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
        failed
          ? {
              id: 'dateien',
              title: 'Dokumente',
              state: {
                kind: 'failed',
                message: 'Dokumente konnten nicht geladen werden.',
                retry: () => setFailed(false),
              } as const,
            }
          : {
              ...section('dateien', 'Dokumente', files),
              count: 1,
            },
      ],
    },
    continuation: [
      section('notiz', 'Notiz', <Input aria-label="Notiz" defaultValue="Rückruf am Vormittag" />),
    ],
    history: [section('verlauf', 'Verlauf', history)],
  };
  return (
    <RecordPage
      variant="standard"
      back={{ label: 'Anfragen', href: '/anfragen' }}
      number="AN-101"
      state={{
        kind: 'ready',
        title: 'Heizkörper im Dachgeschoss bleiben kalt',
        badges: <RequestStatusBadge status={done ? 'geschlossen' : 'offen'} />,
        customer: 'Hausverwaltung Mitte',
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
        next: done
          ? { title: 'Rückruf erledigt', detail: 'Die Anfrage ist abgeschlossen.' }
          : {
              title: 'Nächster Schritt: Rückruf bestätigen',
              detail: 'Kläre, wann du vor Ort sein kannst.',
              action: finish,
              ...(example === 'refused' && {
                feedback: (
                  <ErrorText>Der Rückruf konnte nicht gespeichert werden. Versuche es erneut.</ErrorText>
                ),
              }),
            },
        ...groups,
      }}
    />
  );
}
