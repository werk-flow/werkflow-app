import {
  AlarmClock,
  ArrowLeftRight,
  Award,
  Bot,
  BriefcaseBusiness,
  CalendarCheck,
  CalendarClock,
  CalendarCog,
  CheckCheck,
  BookCheck,
  CircleDashed,
  CircleCheck,
  ClipboardCheck,
  Clock,
  Coffee,
  CreditCard,
  Euro,
  ExternalLink,
  File,
  FileArchive,
  FileCheck,
  FileCheck2,
  FileImage,
  FileSpreadsheet,
  FileText,
  FileType,
  Folder,
  Hammer,
  HelpCircle,
  House,
  KeyRound,
  Link as LinkIcon,
  ListChecks,
  ListTodo,
  Lock,
  MessageSquare,
  Package,
  Palmtree,
  ParkingSquare,
  PhoneCall,
  Play,
  Receipt,
  Route,
  Send,
  Shield,
  ShieldCheck,
  ShoppingCart,
  Smartphone,
  Thermometer,
  TriangleAlert,
  Truck,
  User,
  UserMinus,
  type LucideIcon,
} from 'lucide-react';
import type { ReactElement, ReactNode } from 'react';
import type { StatusFamily } from '@/components/auftraege/status-classes';
import { MaterialMarker, type MaterialState } from '@/components/shared/material-marker';
import { FileIcon, type FileKind } from '@/components/shared/record-rows';
import { FailureIcon, KindIcon, type KindName } from '@/components/ui/kind-icon';
import { LiveDot } from '@/components/ui/live-dot';
import { Marker, type MarkerName } from '@/components/ui/marker';
import { Block, Columns, Example, Group, Row } from './foundation-parts';

/** Typed by the list: a marker that the list gains fails the typecheck until it has its words here. */
const MARKERS: Readonly<Record<MarkerName, { word: string; means: string }>> = {
  emergency: { word: 'Notfall', means: 'Es braucht sofort jemanden.' },
  high: { word: 'Hoch', means: 'Dringender als der Rest. Keine Familie sagt das, also keine Farbe.' },
  undated: { word: 'Ohne Termin', means: 'Wartet darauf, dass jemand es einplant.' },
  material: { word: 'Wartet auf Material', means: 'Ohne das Material geht es nicht weiter.' },
  conflict: { word: 'Konflikt', means: 'Zwei Angaben widersprechen sich.' },
  overdue: { word: 'Überfällig', means: 'Die Frist ist vorbei.' },
  proposal: { word: 'Vorschlag', means: 'Von WerkFlow KI, noch von niemandem bestätigt.' },
  fulfilled: { word: 'Erfüllt', means: 'Eine Bedingung, die stimmt.' },
  review: { word: 'Prüfen', means: 'Eine Bedingung, die sich jemand ansehen muss.' },
};

/** Where a record's material is (shared/record-rows). */
const MATERIAL: Readonly<Record<MaterialState, { word: string; means: string }>> = {
  reserved: { word: 'Reserviert', means: 'Material im Lager' },
  ordered: { word: 'Bestellt bei Beispiel GmbH', means: 'Wartet auf Material' },
};

/** A marker outside the list names its family. */
const FREE: Readonly<Record<StatusFamily, string>> = {
  open: 'Noch nicht begonnen',
  planned: 'Hat einen Termin',
  running: 'Läuft gerade',
  waiting: 'Neu zuweisen',
  done: 'Alles da',
  parked: 'Zurückgestellt',
  problem: '2 Fotos fehlen',
};

/** The signs of the office's task list. A screen may only show an icon that this page shows. */
const TASKS: readonly (readonly [LucideIcon, string])[] = [
  [PhoneCall, 'Rückruf'],
  [Bot, 'Änderungen der KI'],
  [AlarmClock, 'Überfälliger Auftrag'],
  [CalendarCog, 'Fällige Wartung'],
  [CalendarClock, 'Nachfassaktion'],
  [ClipboardCheck, 'Zu prüfen'],
  [Send, 'Einsatz bestätigen'],
  [MessageSquare, 'Offene Rückfrage'],
  [ParkingSquare, 'Wiedervorlage'],
  [Palmtree, 'Urlaubsantrag'],
  [Smartphone, 'Vom Handy'],
  [TriangleAlert, 'Fälliger Mangel'],
  [UserMinus, 'Kontolöschung'],
  [FileCheck, 'Übergabe'],
  [Euro, 'Nachtrag'],
  [KeyRound, 'Zugang prüfen'],
  [CheckCheck, 'Alle gelesen'],
  [Play, 'Ausführung starten'],
  [ShoppingCart, 'Im Shop bestellen'],
  [CircleCheck, 'Entnahme buchen'],
  [Hammer, 'Verbraucht'],
];

/** The signs on the buttons of the time views. */
const TIME: readonly (readonly [LucideIcon, string])[] = [
  [BriefcaseBusiness, 'Arbeit starten'],
  [Route, 'Fahrt starten'],
  [Coffee, 'Pause'],
  [Play, 'Arbeit fortsetzen'],
  [ArrowLeftRight, 'Auftrag wechseln'],
  [HelpCircle, 'Rückfrage'],
  [Thermometer, 'Krank melden'],
  [CalendarCheck, 'Enddatum setzen'],
];

/** The signs beside a link from one record to another. */
const LINKS: readonly (readonly [LucideIcon, string])[] = [
  [Award, 'Geplante Qualifikationen'],
  [Package, 'Projektmaterial'],
  [LinkIcon, 'Dokument verknüpfen'],
  [FileCheck2, 'Arbeitsnachweis verknüpfen'],
  [ExternalLink, 'Verknüpften Datensatz öffnen'],
];

const KINDS: Readonly<Record<KindName, string>> = {
  vacation: 'Urlaub',
  sickness: 'Krankmeldung',
  onCall: 'Bereitschaft',
  job: 'Auftrag',
  workTime: 'Arbeitszeit',
  organization: 'Organisation',
};

const FILES: Readonly<Record<FileKind, string>> = {
  offer: 'Angebot',
  photo: 'Foto',
  document: 'Dokument',
  original: 'Original',
};

/** Settings areas and groups whose symbols appear only here. */
const SETTINGS_AREAS: Readonly<Record<string, LucideIcon>> = {
  Profil: User,
  'Konto & Sicherheit': Shield,
  Passwort: KeyRound,
  'Abonnement & Abrechnung': CreditCard,
  Start: House,
  Rechnungen: Receipt,
  Buchhaltung: BookCheck,
  Großhändler: Truck,
  Zeiterfassung: Clock,
  'Verantwortlichkeiten und Freigaben': ShieldCheck,
};

const LIBRARY_FILES = {
  Ordner: Folder,
  PDF: FileText,
  Bild: FileImage,
  Tabelle: FileSpreadsheet,
  Textdokument: FileType,
  Archiv: FileArchive,
  'Andere Datei': File,
  Festgeschrieben: Lock,
};

const keys = <Key extends string>(record: Readonly<Record<Key, unknown>>): Key[] => {
  const result: Key[] = [];
  for (const key in record) result.push(key);
  return result;
};

/** Every marker of the list with its word, for lib/ui/status-families.test.tsx. */
export function markerSamples(): { word: string; means: string; mark: ReactElement }[] {
  return [
    ...keys(MATERIAL).map((name) => ({
      ...MATERIAL[name],
      mark: (
        <MaterialMarker key={name} name={name}>
          {MATERIAL[name].word}
        </MaterialMarker>
      ),
    })),
    ...keys(MARKERS).map((name) => ({
      ...MARKERS[name],
      mark: (
        <Marker key={name} name={name}>
          {MARKERS[name].word}
        </Marker>
      ),
    })),
  ];
}

export function MarkerBlock(): ReactNode {
  return (
    <Block
      title="Marker, Art-Symbole und Live-Punkt"
      purpose="Ein Marker nennt eine Ausnahme an einem Eintrag, der seinen Zustand behält. Ein Art-Symbol sagt, was ein Eintrag ist. Der Live-Punkt sagt, dass gerade jemand arbeitet."
    >
      <Columns width={224}>
        {markerSamples().map(({ word, means, mark }) => (
          <div key={word} className="grid gap-1">
            <Row>{mark}</Row>
            <p className="text-xs text-muted-foreground">{means}</p>
          </div>
        ))}
      </Columns>
      <Group
        title="Freier Marker"
        note="Für Worte, die nicht in der Liste stehen. Er nennt die Familie, deren Bedeutung er teilt."
      >
        <Row>
          {keys(FREE).map((family) => (
            <Marker key={family} family={family}>
              {FREE[family]}
            </Marker>
          ))}
        </Row>
      </Group>
      <Columns width={320}>
        <Group title="In einer zweiten Zeile" note="Die Worte sind kleiner, die Scheibe bleibt gleich groß.">
          <Row>
            <Marker name="overdue" secondary>
              Überfällig
            </Marker>
            <Marker name="high" secondary>
              Hoch
            </Marker>
          </Row>
        </Group>
        <Group
          title="Über mehrere Zeilen"
          note="Das Zeichen steht in der Mitte der ersten Zeile, in beiden Größen."
        >
          {[false, true].map((secondary) => (
            <div
              key={String(secondary)}
              data-wrapped-markers=""
              className="grid gap-2"
              style={{ maxWidth: 192 }}
            >
              <Marker name="review" wrap secondary={secondary}>
                Vielleicht doppelt: schon einmal erfasst
              </Marker>
              <Marker name="high" wrap secondary={secondary}>
                Dringender als alle anderen in der Liste
              </Marker>
              <Marker family={null} glyph={House} wrap secondary={secondary}>
                Liegt im Lager und ist für dich reserviert
              </Marker>
              <Marker name="overdue" wrap secondary={secondary}>
                Überfällig
              </Marker>
            </div>
          ))}
        </Group>
        <Group title="Live-Punkt" note="Jetzt arbeitet jemand daran. Er ist kein Zustand.">
          <Row>
            <LiveDot />
          </Row>
        </Group>
      </Columns>
      <Group title="Art-Symbole" note="Grau, denn eine Art ist kein Zustand.">
        <Row>
          <Example label="Ausgewählt">
            <div className="rounded-md bg-accent p-2">
              <KindIcon kind="job" selected />
            </div>
          </Example>
          {keys(FILES).map((kind) => (
            <Example key={kind} label={FILES[kind]}>
              <FileIcon kind={kind} />
            </Example>
          ))}
          {keys(KINDS).map((kind) => (
            <Example key={kind} label={KINDS[kind]}>
              <KindIcon kind={kind} />
            </Example>
          ))}
        </Row>
      </Group>
      {/* Plain symbols from fingerabdruck-symbole at 375 and 1280 px. */}
      <Group
        title="Arbeitsschritte"
        note="Ein offener Schritt bleibt grau. Erledigte Schritte tragen den Marker „Erfüllt“."
      >
        <Row>
          <Example label="Aufgaben">
            <ListTodo className="size-4 text-muted-foreground" aria-hidden="true" />
          </Example>
          <Example label="Plan">
            <ListChecks className="size-4 text-muted-foreground" aria-hidden="true" />
          </Example>
          <Example label="Offener Schritt">
            <CircleDashed className="size-4 text-muted-foreground" aria-hidden="true" />
          </Example>
        </Row>
      </Group>
      <Group
        title="Einstellungen"
        note="Vor dem Namen eines Bereichs oder einer Gruppe in den Einstellungen."
      >
        <Row>
          {Object.entries(SETTINGS_AREAS).map(([area, Icon]) => (
            <Example key={area} label={area}>
              <Icon className="size-4 text-muted-foreground" aria-hidden="true" />
            </Example>
          ))}
        </Row>
      </Group>
      <Group title="Dateien" note="Grau, vor dem Namen. Das Schloss steht vor den Worten, die es erklären.">
        <Row>
          {keys(LIBRARY_FILES).map((name) => {
            const Glyph = LIBRARY_FILES[name];
            return (
              <Example key={name} label={name}>
                <Glyph className="size-4 text-muted-foreground" aria-hidden="true" />
              </Example>
            );
          })}
        </Row>
      </Group>
      <Group title="Fehler-Symbole" note="Rot, vor einem Bereich, der fehlt. Nur SectionError setzt sie.">
        <Row>
          <Example label="Nicht geladen">
            <FailureIcon blocked={false} />
          </Example>
          <Example label="Erst etwas erledigen">
            <FailureIcon blocked />
          </Example>
        </Row>
      </Group>
    </Block>
  );
}

/** A block of its own: `markers.spec.ts` measures every sign of `MarkerBlock` in one screenshot. */
export function TaskSignBlock(): ReactNode {
  return (
    <Block title="Aufgaben-Symbole" purpose="Vor einer Aufgabe. Das Symbol sagt, worum es geht.">
      <Row>
        {TASKS.map(([Icon, label]) => (
          <Example key={label} label={label}>
            <KindIcon action={Icon} />
          </Example>
        ))}
      </Row>
    </Block>
  );
}

/** Bare signs with their words, as a button or a link shows them. */
function SignBlock({
  title,
  purpose,
  signs,
}: {
  title: string;
  purpose: string;
  signs: readonly (readonly [LucideIcon, string])[];
}): ReactNode {
  return (
    <Block title={title} purpose={purpose}>
      <Row>
        {signs.map(([Icon, label]) => (
          <Example key={label} label={label}>
            <Icon className="size-4" aria-hidden="true" />
          </Example>
        ))}
      </Row>
    </Block>
  );
}

export function LinkSignBlock(): ReactNode {
  return (
    <SignBlock
      title="Verknüpfungs-Symbole"
      purpose="An einer Verknüpfung mit einem anderen Datensatz."
      signs={LINKS}
    />
  );
}

export function TimeSignBlock(): ReactNode {
  return (
    <SignBlock title="Zeiterfassungs-Symbole" purpose="An einer Aktion der Zeiterfassung." signs={TIME} />
  );
}
