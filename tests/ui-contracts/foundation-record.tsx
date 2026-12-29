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
import { DetailColumns } from '@/components/shared/detail-columns';
import { fieldRecordLoading } from '@/components/shared/field-record-loading';
import { MetadataFieldEditor } from '@/components/shared/metadata-field-editor';
import { MetadataSection } from '@/components/shared/metadata-section';
import { MaterialMarker, ReadinessStrip, RecordRow } from '@/components/shared/record-rows';
import { Marker } from '@/components/ui/marker';
import { StatusPill } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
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
      <Example label="Einsatz">
        <div className="h-dvh [--shell-actions:0px]">
          {fieldRecordLoading((tracks) => (
            <DetailColumns layout="field">{tracks}</DetailColumns>
          ))}
        </div>
      </Example>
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

/** One specimen for the registry, the layout measurements and their loading counterparts. */
export type RecordExample =
  | 'ready'
  | 'loading'
  | 'no-step'
  | 'waiting'
  | 'busy'
  | 'refused'
  | 'grouped-history'
  | 'files-only'
  | 'field-types'
  | 'card-fields'
  | 'card-own-editor';
const CONTROLS = {
  Datum: ['date', '2026-12-12'],
  Uhrzeit: ['time', '08:00'],
  Art: ['select', 'heizung'],
} as const;

function RecordFacts({
  loading,
  readOnly,
  allTypes,
}: {
  loading: boolean;
  readOnly: boolean;
  allTypes: boolean;
}) {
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
      loading={loading}
      isEditable={!readOnly}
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
        ...(readOnly ? [{ label: 'Adresse', value: 'Heizungsraumzuleitungserneuerungsarbeiten' }] : []),
      ]}
    />
  );
}

/** Editable facts as a card, as the app's records show them: a date, a duration, and a select long enough for its search. */
function CardFacts({ bringsEditor }: { bringsEditor: boolean }) {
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
      {...(bringsEditor ? { editor: MetadataFieldEditor } : {})}
      fields={[
        field('Eintritt', 'date', '2026-12-10'),
        field('Dauer', 'duration', '2'),
        field('Kolonne', 'select', 'Kolonne 3'),
      ]}
    />
  );
}

function Visits({ loading }: { loading: boolean }) {
  return (
    <div className="divide-y">
      <RecordRow
        kind="dated"
        loading={loading}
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
        loading={loading}
        date={null}
        title="Heizungsanlage"
        meta="Noch niemand"
        status={<Marker name="undated">Ohne Termin</Marker>}
      />
    </div>
  );
}

function Materials({ loading, supplier }: { loading: boolean; supplier?: string }) {
  return (
    <div className="divide-y">
      <RecordRow
        kind="quantity"
        loading={loading}
        title="Kupferrohr"
        quantity="12 m"
        status={<MaterialMarker name="reserved">Reserviert</MaterialMarker>}
      />
      <RecordRow
        kind="quantity"
        loading={loading}
        title="Heizkörper"
        quantity="2 Stück"
        status={
          <MaterialMarker name="ordered">{supplier ? `Bestellt bei ${supplier}` : 'Bestellt'}</MaterialMarker>
        }
      />
    </div>
  );
}

export function StandardRecord({ example = 'ready' }: { example?: RecordExample }) {
  const loading = example === 'loading';
  const noStep = example === 'no-step';
  const [done, setDone] = useState(false);
  const [failed, setFailed] = useState(example === 'refused');
  const [archived, setArchived] = useState(false);
  const section = (id: string, title: string, content: ReactNode, skeleton?: React.ReactElement) => ({
    id,
    title,
    state: loading
      ? ({ kind: 'loading', ...(skeleton && { skeleton }) } as const)
      : ({ kind: 'ready', content } as const),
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
  const card = example === 'card-fields' || example === 'card-own-editor';
  const facts = (
    <RecordFacts loading={loading} readOnly={noStep} allTypes={card || example === 'field-types'} />
  );
  const visits = <Visits loading={loading} />;
  const materials = (
    <Materials loading={loading} {...(noStep && { supplier: 'Heizungsfachhandel Berlin GmbH' })} />
  );
  const history = (
    <RecordRow loading={loading} kind="history" date="12.12.2026">
      {archived ? 'Anfrage archiviert' : done ? 'Rückruf bestätigt' : 'Anfrage erfasst'}
    </RecordRow>
  );
  const files =
    example === 'files-only' ? (
      <div className="divide-y">
        <RecordRow kind="file" icon="offer" title="Angebot" meta="Angenommen" link={{ href: '#notiz' }} />
        <RecordRow kind="file" icon="photo" title="Fotos" meta="12.12.2026" link={{ href: '#notiz' }} />
        <RecordRow
          kind="file"
          icon="document"
          title="Wartungsbericht"
          meta="Anna Beispiel"
          status={
            <StatusPill domain="offer" state="entwurf">
              Entwurf
            </StatusPill>
          }
          link={{ href: '#notiz' }}
        />
      </div>
    ) : (
      <RecordRow
        kind="file"
        loading={loading}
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
      <ReadinessStrip families={['done', 'done', 'waiting']} loading={loading}>
        2 von 3 erfüllt
      </ReadinessStrip>
      {loading ? <Skeleton className="h-5 w-2/3" /> : 'Bitte vor dem Termin anrufen.'}
    </>
  );
  const details = card ? <CardFacts bringsEditor={example === 'card-own-editor'} /> : checks;
  const groups = {
    groupHistory: example === 'grouped-history',
    main: [section('details', 'Details', details, checks), section('termin', 'Termin', visits, visits)],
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
          {facts}
        </>,
        <>
          <Skeleton className="h-6 w-3/4" />
          <Skeleton className="h-5 w-1/2" />
          {facts}
        </>,
      ),
      section('ort', 'Einsatzort', 'Musterweg 1, Berlin'),
    ],
    side: {
      afterMain: [
        {
          ...section('material', 'Material', materials, materials),
          ...(!loading &&
            example === 'refused' && {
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
          : {
              ...section('dateien', 'Dokumente', files, files),
              ...(!loading && { count: example === 'files-only' ? 3 : 1 }),
            },
      ],
    },
    continuation: [
      section('notiz', 'Notiz', <Input aria-label="Notiz" defaultValue="Rückruf am Vormittag" />),
    ],
    history: [section('verlauf', 'Verlauf', history, history)],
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
              badges: 'small',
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
              ...(example === 'files-only' && { side: { afterFacts: groups.side.afterFacts } }),
            }
      }
    />
  );
}
