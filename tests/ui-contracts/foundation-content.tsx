import { FieldRecordFixture } from './foundation-field-record';
import { FoundationLines } from './foundation-lines';
import { FormBlock } from './foundation-form';
import { ChatBlock } from './foundation-chat';
import { FoundationRecord, StandaloneRecord, StandardRecord } from './foundation-record';
import { DropBlock, SelectionBlock } from './foundation-selection';
import { FoundationList } from './foundation-list';
import { Navigation, Phone, Search, Wrench } from 'lucide-react';
import { useRef } from 'react';
import { boardColumns } from '@/lib/calendar/board-layout';
import { AiMarkdown } from '@/components/shared/ai-markdown';
import { ArchivableRowMenu, RowNameButton } from '@/components/shared/archivable-row';
import {
  CalendarDayCell,
  CalendarGrid,
  CalendarGridHead,
  CalendarGridRows,
  CalendarHoursBar,
  CalendarLane,
  CalendarNameCell,
  CalendarRow,
  CalendarTeamRow,
} from '@/components/shared/calendar-grid';
import {
  TimelineHeader,
  NowIndicator,
  DAY_TIMELINE_CLASS,
  timelineNameProps,
  timelineRowProps,
  timelineStyle,
} from '@/components/shared/calendar-timeline';
import { DAY_NAME_COLUMN_PX } from '@/lib/calendar/day-layout';
import { VisitLegend, loadingVisit } from '@/components/shared/calendar-visit';
import { CalendarMonth, LoadingMonthWeek, useDesktopMonth } from '@/components/shared/calendar-month';
import { CalendarPage } from '@/components/shared/calendar-page';
import { CalendarPaneSkeleton } from '@/components/shared/calendar-page-skeleton';
import { CalendarPane, CalendarPlanRow } from '@/components/shared/calendar-plan';
import { WorkerStartSkeleton } from '@/components/dashboard/worker-start-skeleton';
import { OnCallNowSkeleton } from '@/components/loading-states/on-call-now-skeleton';
import { ListDay, listDayRow } from '@/components/shared/list-day';
import { ListDayVisit } from '@/components/shared/list-day-visit';
import { KalenderContentSkeleton } from '@/components/loading-states/kalender-content-skeleton';
import { CalendarHeaderSkeleton } from '@/components/loading-states/kalender-page-skeleton';
import { ClientRecipientLine } from '@/components/shared/client-recipient-line';
import { DetailColumns } from '@/components/shared/detail-columns';
import { DetailPageHeader } from '@/components/shared/detail-page-header';
import { EntityLinkCard } from '@/components/shared/entity-link-card';
import { IosInstallHint } from '@/components/shared/ios-install-hint';
import { ListPagination } from '@/components/shared/list-pagination';
import { MetadataSection } from '@/components/shared/metadata-section';
import { PageHeader } from '@/components/shared/page-header';
import { PageBody, PageShell } from '@/components/shared/page-shell';
import { PhotoGrid } from '@/components/shared/photo-grid';
import { StandaloneMessage, StandaloneMessageSkeleton } from '@/components/shared/standalone-message';
import { RegionLoadError } from '@/components/shared/region-load-error';
import { WORK } from '@/components/shared/embedded-work-layout';
import { ListPageToolbar } from '@/components/shared/list-toolbar';
import { StaleRegion } from '@/components/shared/stale-region';
import { textPlaceholder } from '@/components/shared/text-placeholder';
import { TimeFacts, TimeRing } from '@/components/shared/time-ring';
import { WeekChart } from '@/components/shared/week-chart';
import { InitialsStack } from '@/components/ui/avatar';
import { StatusPill } from '@/components/ui/badge';
import { TableActionsCell } from '@/components/ui/row-actions';
import { Banner, type BannerVariant } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { figureClass } from '@/components/ui/figure';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { ErrorText } from '@/components/ui/error-text';
import { InlinePending } from '@/components/ui/inline-pending';
import { ListRow } from '@/components/ui/list-row';
import { PendingRow } from '@/components/ui/pending-row';
import { SectionError } from '@/components/ui/section-error';
import { ScrollRegion } from '@/components/ui/scroll-region';
import { Separator } from '@/components/ui/separator';
import { ButtonSkeleton } from '@/components/ui/button-skeleton';
import { Skeleton } from '@/components/ui/skeleton';
import { SkeletonList, SkeletonTable, type SkeletonColumn } from '@/components/ui/skeleton-table';
import { SortableTableHead } from '@/components/ui/sortable-table-head';
import { Spinner } from '@/components/ui/spinner';
import { TabStripSkeleton } from '@/components/ui/tab-strip-skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Block, Columns, Example, Group, ignore, Row, Stage } from './foundation-parts';
import { FoundationSections } from './section-fixture';

const retry = (): Promise<void> => Promise.resolve();

const WEEK = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'].map((label, index) => {
  const [workMinutes = 0, breakMinutes = 0, overtimeMinutes = 0] =
    [
      [480, 30, 0],
      [480, 30, 60],
    ][index] ?? [];
  return {
    label,
    date: `2026-09-${String(7 + index).padStart(2, '0')}`,
    workMinutes,
    breakMinutes,
    overtimeMinutes,
    totalMinutes: workMinutes + breakMinutes + overtimeMinutes,
  };
});

const COLUMNS: readonly SkeletonColumn[] = [
  { id: 'title', header: 'Auftrag' },
  { id: 'client', header: 'Kunde' },
  { id: 'hours', header: 'Stunden', numeric: true },
  { id: 'actions', header: '' },
];

const ROWS: readonly { label: string; hours: string | null; shown?: string; selected?: true }[] = [
  { label: 'Normal', hours: '2,50' },
  { label: 'Zeiger darüber', hours: '12,00', shown: 'hover' },
  { label: 'Gedrückt', hours: '0,00', shown: 'active' },
  { label: 'Tastaturfokus', hours: '1,25', shown: 'focus-visible' },
  { label: 'Ausgewählt', hours: null, selected: true },
];

function RowTable() {
  return (
    <div className="rounded-lg border">
      <Table scrollLabel="Beispieltabelle">
        <TableHeader>
          <TableRow>
            <SortableTableHead
              label="Auftrag"
              column="title"
              currentColumn="title"
              currentDirection="asc"
              onSort={ignore}
            />
            <TableHead>Kunde</TableHead>
            <TableHead numeric>Stunden</TableHead>
            <TableHead>
              <span className="sr-only">Aktionen</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {ROWS.map(({ label, hours, shown, selected }) => (
            <TableRow
              key={label}
              interactive
              data-shown-state={shown}
              data-state={selected ? 'selected' : undefined}
            >
              <TableCell>
                <RowNameButton name={label} onOpen={ignore} />
              </TableCell>
              <TableCell>
                <ClientRecipientLine
                  clientName="Beispiel GmbH"
                  recipientName={selected ? 'Hausverwaltung Muster' : null}
                />
              </TableCell>
              <TableCell numeric>{hours}</TableCell>
              <TableActionsCell>
                <ArchivableRowMenu
                  entry={{ id: label, archived: false }}
                  actions={{ onEdit: ignore, onSetArchived: ignore, isBusy: () => false }}
                />
              </TableActionsCell>
            </TableRow>
          ))}
          <PendingRow columns={COLUMNS} cells={{ title: 'Gerade angelegt', actions: ' ' }} interactive />
        </TableBody>
      </Table>
    </div>
  );
}

export function ListBlock() {
  const desktop = useDesktopMonth();
  return (
    <Block
      title="Listen und Zeilen"
      purpose="Dieselben Einträge als Tabelle am Schreibtisch und als Karten auf dem Handy."
    >
      <Group
        title="Wochenraster"
        note="Beim Scrollen bleiben die Namen und die Wochentage sichtbar. Ein Rahmen markiert den heutigen Tag."
      >
        <WeekGridExample />
      </Group>
      <Group title="Tageskalender" note="Die rote Linie zeigt die aktuelle Uhrzeit.">
        <ScrollRegion name="calendar" axes="both">
          <div role="grid" aria-label="Tageskalender" style={{ width: DAY_NAME_COLUMN_PX + 24 * 60 }}>
            <TimelineHeader hourWidth={60} />
            <div role="row" {...timelineRowProps(1, false)}>
              <div role="rowheader" {...timelineNameProps}>
                <InitialsStack names people={[GRID_PEOPLE[0]]} />
              </div>
              <div role="gridcell" className={DAY_TIMELINE_CLASS} style={timelineStyle(60)}>
                <NowIndicator offset={90} />
              </div>
            </div>
          </div>
        </ScrollRegion>
      </Group>
      <Group title="Monatskalender" note="Die Wochentage bleiben beim Scrollen sichtbar.">
        <div role="grid" aria-label="Monatskalender">
          <CalendarMonth desktop={desktop}>
            <LoadingMonthWeek desktop={desktop} />
          </CalendarMonth>
        </div>
      </Group>
      <Group title="Tabelle" note="Zahlen stehen rechts, ein Strich heißt: keine Angabe.">
        <RowTable />
        <ListPagination label="Beispielseiten" page={2} total={128} onPageChange={ignore} />
      </Group>
      <Columns width={320}>
        <Group title="ListRow als Karte" note="Eine Zeile auf dem Handy.">
          {ROWS.filter(({ selected }) => !selected).map(({ label, shown }) => (
            <ListRow key={label} interactive data-shown-state={shown}>
              <span className="min-w-0 truncate text-sm font-medium">{label}</span>
              <StatusPill domain="work" state="execution_complete">
                Erledigt
              </StatusPill>
            </ListRow>
          ))}
        </Group>
        <Group title="ListRow ohne Rahmen" note="Eine Zeile in einer geteilten Karte.">
          <div className="divide-y rounded-lg border">
            {['Pumpe tauschen', 'Filter reinigen'].map((title) => (
              <ListRow key={title} variant="plain" interactive>
                <span className="text-sm">{title}</span>
              </ListRow>
            ))}
          </div>
        </Group>
        <Group title="Fotos" note="Vier Kacheln je Zeile. Ein Druck öffnet das Foto.">
          <PhotoGrid
            photos={['Therme', 'Abgasführung', 'Keilriemen und Spannrolle an der Rückseite'].map((label) => ({
              id: label,
              label,
              name: label,
              pending: false,
              onOpen: ignore,
            }))}
          />
        </Group>
      </Columns>
    </Block>
  );
}

const GRID_DAYS = boardColumns({
  anchorIso: '2026-12-14',
  horizonWeeks: 1,
  hideWeekends: false,
  todayIso: '2026-12-16',
});
const GRID_PEOPLE = [
  { name: 'Kim Koch', initials: 'KK', share: 31 / 39, over: false, label: '31/39 Std.' },
  { name: 'Jan Braun', initials: 'JB', share: 1, over: true, label: '40/39 Std.' },
] as const;

/** The calendar's week: a head, a team's line and two people. */
function WeekGridExample() {
  const scroller = useRef<HTMLDivElement>(null);
  return (
    <CalendarPlanRow stale={false} unconfirmed={false}>
      <CalendarPane week phoneQueue={false} busy={false} inert={false} scrollerRef={scroller}>
        <VisitLegend />
        <CalendarGrid role="grid" aria-label="Wochenraster" columns={GRID_DAYS}>
          <CalendarGridHead columns={GRID_DAYS} labels={new Map([['2026-12-18', 'Betriebsruhe']])} />
          <CalendarGridRows columns={GRID_DAYS}>
            <CalendarTeamRow>
              <span className="self-center">Team Nord</span>
            </CalendarTeamRow>
            {GRID_PEOPLE.map(({ name, initials, ...hours }, person) => (
              <CalendarRow key={name} lanes={1} density="comfortable">
                <CalendarNameCell
                  avatar={<InitialsStack people={[{ name, initials }]} />}
                  name={name}
                  detail="Mitarbeiter"
                  hours={<CalendarHoursBar {...hours} description={`${hours.label} geplant`} />}
                />
                {GRID_DAYS.map((column, index) => (
                  <CalendarDayCell
                    key={column.date}
                    role="gridcell"
                    index={index}
                    tone={column.isWeekend ? 'off' : index === 4 ? 'holiday' : 'open'}
                    blocked={person === 1 && index === 0}
                  />
                ))}
                <CalendarLane column={1 + person} span={2} lane={0}>
                  {loadingVisit()}
                </CalendarLane>
              </CalendarRow>
            ))}
          </CalendarGridRows>
        </CalendarGrid>
      </CalendarPane>
    </CalendarPlanRow>
  );
}

export function RegionBlock() {
  return (
    <Block
      title="Leer, lädt, Fehler"
      purpose="Was ein Bereich zeigt, wenn er keine Einträge hat, noch lädt oder nicht laden konnte. Er sagt immer, warum, und was als Nächstes geht."
    >
      <Group title="Leer" note="Was fehlt, warum, und genau ein nächster Schritt.">
        <Columns width={280}>
          <EmptyState
            title="Noch keine Aufträge"
            reason="Hier erscheinen Aufträge, sobald einer angelegt ist."
            action={<Button variant="outline">Auftrag anlegen</Button>}
          />
          <EmptyState
            title="Keine Aufträge gefunden"
            reason="Kein Auftrag passt zu deinem Filter."
            onReset={ignore}
          />
          <EmptyState title="Alles erledigt" reason="Es wartet keine Aufgabe auf dich." done />
          <EmptyState
            size="compact"
            title="Noch keine Notizen"
            reason="Zu diesem Auftrag gibt es nichts."
            nextStep="Das Büro kann eine Notiz anlegen."
          />
        </Columns>
      </Group>
      <Group title="Lädt" note="Der Platzhalter hat die Form dessen, was kommt.">
        <Example label="Aufträge und Projekte beim Kunden">{WORK}</Example>
        <ListPageToolbar
          search={{
            label: 'Aufträge durchsuchen',
            placeholder: 'Nummer, Titel, Kunde…',
            refresh: 'Liste aktualisieren',
            loading: true,
          }}
        />
        <SkeletonTable columns={COLUMNS.slice(0, 3)} interactive className="hidden md:block" />
        <Columns width={280}>
          <Example label="SkeletonList">
            <SkeletonList count={2} className="w-full" />
          </Example>
          <Example label="Skeleton">
            <Skeleton className="h-4 w-24" />
          </Example>
          <Example label="textPlaceholder für mehrzeilige Hinweise">
            {textPlaceholder('Betrifft eine Rechnung. Frag deine Steuerberatung nach dem Konto.')}
          </Example>
          <Example label="ButtonSkeleton: so groß wie sein Knopf">
            <ButtonSkeleton variant="outline">
              <Search className="size-4" />
              Auftrag suchen
            </ButtonSkeleton>
          </Example>
          <Example label="TabStripSkeleton: so breit wie seine Tabs">
            <TabStripSkeleton labels={['Offen', 'Erledigt']} />
          </Example>
          <Example label="Spinner und InlinePending: hier läuft gerade etwas">
            <Row>
              <Spinner />
              <InlinePending active label="Wird gespeichert" />
            </Row>
          </Example>
        </Columns>
      </Group>
      <Group
        title="Fehler"
        note="Was nicht geladen wurde, was trotzdem geht, und der Weg zurück. Ohne „Erneut versuchen“ steht dort, was zuerst zu erledigen ist."
      >
        <Columns width={320}>
          <SectionError title="Die Termine konnten nicht geladen werden" onRetry={retry} />
          <RegionLoadError title="Das Material konnte nicht geladen werden">
            Die übrigen Angaben zum Auftrag sind aktuell.
          </RegionLoadError>
          <SectionError title="Die Rechnung lässt sich noch nicht ausstellen">
            <ul className="list-disc space-y-1 pl-5">
              <li>Die Steuernummer fehlt.</li>
              <li>Eine Position hat keinen Preis.</li>
            </ul>
          </SectionError>
          <StaleRegion stale onRetry={retry}>
            <ListRow>
              <span className="text-sm">Pumpe tauschen</span>
            </ListRow>
          </StaleRegion>
          <StandaloneMessage
            kind="blocked"
            title="Einladung abgelaufen"
            description="Diese Einladung ist abgelaufen. Bitte fordere eine neue Einladung an."
          >
            <Button className="max-md:w-full">Zurück zu WerkFlow</Button>
          </StandaloneMessage>
          <StandaloneMessageSkeleton kind="blocked">Zurück zu WerkFlow</StandaloneMessageSkeleton>
          <Example label="ErrorText: direkt an der Stelle, an der etwas fehlt">
            <ErrorText>Speichern hat nicht geklappt. Versuche es noch einmal.</ErrorText>
          </Example>
        </Columns>
      </Group>
    </Block>
  );
}

const BANNERS: Readonly<Record<BannerVariant, string>> = {
  success: 'Der Auftrag ist geparkt.',
  error: 'Der Auftrag konnte nicht gespeichert werden.',
  info: 'Für diesen Tag gibt es schon einen Einsatz.',
  progress: 'Der Export wird vorbereitet …',
};
const isBannerVariant = (name: string): name is BannerVariant => Object.hasOwn(BANNERS, name);

export function MessageBlock() {
  return (
    <Block
      title="Rückmeldungen"
      purpose="Die Meldung oben auf der Seite, nachdem etwas geklappt hat oder nicht."
    >
      <Columns width={420}>
        {Object.keys(BANNERS)
          .filter(isBannerVariant)
          .map((variant, id) => (
            <Example key={variant} label={variant}>
              <div style={{ width: '100%' }}>
                <Stage height={variant === 'success' ? 112 : 88}>
                  <Banner
                    banner={{
                      id,
                      variant,
                      message: BANNERS[variant],
                      ...(variant === 'success' ? { actionLabel: 'Rückgängig', onAction: ignore } : {}),
                    }}
                    onDismiss={ignore}
                  />
                </Stage>
              </div>
            </Example>
          ))}
      </Columns>
      <Group title="Installationshinweis" note="Einmalig auf dem iPhone, bis man ihn schließt.">
        <Stage height={264} shellWidth>
          <IosInstallHint />
        </Stage>
      </Group>
    </Block>
  );
}

const FACTS = ['Beispiel GmbH', 'Musterweg 4, 10115 Berlin'].map((value, index) => ({
  label: index === 0 ? 'Kunde' : 'Einsatzort',
  value,
  editableConfig: { type: 'text' as const, currentValue: value, onSave: retry },
}));

export function PageBlock() {
  return (
    <Block
      title="Seitenaufbau"
      purpose="Der Rahmen, in dem jede Seite steht: Kopf, Inhalt, Spalten und Karten."
    >
      <FoundationList />
      <Group title="Dein Tag">
        <ListDay onCall={<OnCallNowSkeleton />}>
          <WorkerStartSkeleton />
        </ListDay>
        <ListDayVisit
          status={
            <StatusPill domain="work" state="in_progress">
              Läuft
            </StatusPill>
          }
          time="Jetzt · 07:30–12:00"
          title="Heizungsanlage"
          work="Familie Berger"
          place="Ahornweg 7, Kassel"
          shortcuts={[
            { icon: Navigation, label: 'Route', href: '#anlage' },
            { icon: Phone, label: 'Anrufen', href: '#anlage' },
          ]}
          open={{ href: '#anlage', label: 'Einsatz öffnen', caption: 'Jetzt: Heizungsanlage' }}
        />
        <ul>
          {listDayRow({
            id: 'anlage',
            href: '#anlage',
            title: 'Heizungsanlage',
            about: null,
            next: null,
            times: [],
            current: true,
            status: (
              <StatusPill domain="work" state="in_progress" washed>
                Läuft
              </StatusPill>
            ),
          })}
        </ul>
      </Group>
      <SelectionBlock />
      <Group
        title="Kalender"
        note="Während die Termine laden, bleiben die Plätze für die Ansichten und das Blättern frei."
      >
        <CalendarPage embedded={false}>
          <CalendarHeaderSkeleton office />
          <CalendarPaneSkeleton>
            <KalenderContentSkeleton view="week" isAdminOrManager />
          </CalendarPaneSkeleton>
        </CalendarPage>
      </Group>
      <DropBlock />
      <ChatBlock />
      <FoundationRecord />
      <Group title="Einsatz">
        <div className="h-dvh [--shell-actions:0px]">
          <FieldRecordFixture />
        </div>
      </Group>
      <Group
        title="Detailseite mit mehreren Abschnitten"
        note="Die Dokumente stehen je nach Platz unter den Angaben oder beim Material."
      >
        <StandardRecord />
      </Group>
      <Group
        title="Detailseite ohne App-Rahmen"
        note="Über dem Titel steht der Bereich. Der Schritt enthält das Formular, mit dem er erledigt wird."
      >
        <StandaloneRecord />
      </Group>
      <FoundationLines />
      <FormBlock />
      <Group
        title="Arbeitszeit"
        note="Der Tag als Ring gegen sein Ziel, die Woche als Balken je Tag. Beide zeigen Arbeit, Pause und Überstunden in denselben Farben."
      >
        <Columns width={320}>
          <Row>
            <TimeRing totalMinutes={570} breakMinutes={30} targetMinutes={480}>
              <span className={figureClass('running')}>9:30:00</span>
            </TimeRing>
          </Row>
          <TimeFacts
            facts={[
              { part: 'work', label: 'Arbeitszeit', value: '8 Std.' },
              { part: 'break', label: 'Pause', value: '30 Min.' },
              { part: 'overtime', label: 'Überstunden heute', value: '1 Std.' },
            ]}
          />
          <WeekChart
            weekData={WEEK}
            todayIndex={1}
            weekLabel={{ dateRange: '7. – 13. September', kw: 'KW 37' }}
          />
        </Columns>
      </Group>
      <Group title="Detailseite" note="Pfad, Titel, Zustand und Aktionen; darunter die Angaben in Spalten.">
        <div className="rounded-lg border">
          <PageShell>
            <DetailPageHeader
              breadcrumbs={[{ label: 'Aufträge', href: '#auftraege' }, { label: 'AUF-2026-0412' }]}
              title="Heizung warten"
              subtitle="Beispiel GmbH"
              badges={
                <StatusPill domain="work" state="execution_complete">
                  Erledigt
                </StatusPill>
              }
              actions={<Button variant="outline">Bearbeiten</Button>}
            />
            <PageBody>
              <DetailColumns layout="halves">
                <MetadataSection title="Angaben" isEditable fields={FACTS} />
                <Card>
                  <CardHeader>
                    <CardTitle>Verknüpft</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <EntityLinkCard
                      title="Heizungsanlage"
                      href="#anlage"
                      icon={<Wrench className="size-4" />}
                      metadata={[{ label: 'Baujahr', value: '2014' }]}
                    />
                    <Separator className="my-4" />
                    <AiMarkdown text={'**WerkFlow KI** schreibt Text mit:\n\n- Listen\n- `Code`'} />
                  </CardContent>
                </Card>
              </DetailColumns>
            </PageBody>
          </PageShell>
        </div>
      </Group>
      <FoundationSections />
    </Block>
  );
}

export function PageTitle() {
  return (
    <PageHeader
      eyebrow="WerkFlow"
      title="Grundlagen"
      subtitle="Die echten Bausteine der App auf einer Seite. Ändert sich ein Baustein oder eine Farbe, ändert sich diese Seite mit."
    />
  );
}
