import { CalendarDays, Check, CircleDashed, Layers, MapPin, Users } from 'lucide-react';
import { useLayoutEffect, useState } from 'react';
import Link from './day-view-link-boundary';
import { AreaNav } from '@/components/shared/area-nav';
import { useListPreview } from '@/components/shared/list-preview';
import { KindIcon } from '@/components/ui/kind-icon';
import { FigureMarker } from '@/components/ui/figure-marker';
import { ButtonSkeleton } from '@/components/ui/button-skeleton';
import { Section, type RegionState } from '@/components/shared/section';
import { PageTabs } from '@/components/ui/page-tabs';
import { ListFigures } from '@/components/shared/list-figures';
import { ListFilterSheetSkeleton, ListFiltersSkeleton } from '@/components/shared/list-filter-buttons';
import { ListFilterChips, ListFilters, ListFilterSheet } from '@/components/shared/list-filters';
import { ListPage, ListPageContent } from '@/components/shared/list-page';
import { ListPageSplit } from '@/components/shared/list-page-split';
import { ListPageRows, ListPageSkeleton } from '@/components/shared/list-page-frame';
import { ListPreviewSkeleton, ListResultSkeleton } from '@/components/shared/list-result-frame';
import { ListRange } from '@/components/shared/list-pagination';
import { ListPreview, ListPreviewRow, ListResultRow } from '@/components/shared/list-rows';
import { InitialsStack } from '@/components/ui/avatar';
import { StatusPill } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { Button } from '@/components/ui/button';
import { DatePicker } from '@/components/ui/date-picker';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Marker } from '@/components/ui/marker';
import { ListProgress } from '@/components/ui/progress';
import { RadioGroup } from '@/components/ui/radio-group';
import { ColumnsTableHeader, hiddenHeader, SkeletonRows } from '@/components/ui/skeleton-table';
import { Table, TableBody, TableCell, TableRow } from '@/components/ui/table';
import { Group } from './foundation-parts';

const samples = [
  {
    title: 'Liefertermin für die Heizungsanlage im Dachgeschoss prüfen',
    number: 'A-024',
    customer: 'Hausverwaltung am Park',
  },
  { title: 'Rückruf vereinbaren', number: 'A-023', customer: 'Familie Sommer' },
] as const;
function exampleTasks() {
  return window.uiContractFixture === 'list-page'
    ? Array.from({ length: 24 }, (_, i) => ({
        ...(i % 2 ? samples[1] : samples[0]),
        number: 'A-' + (100 + i),
      }))
    : [...samples];
}
const people = [
  { name: 'Kim Koch', initials: 'KK' },
  { name: 'Jan Braun', initials: 'JB' },
  { name: 'Lea Roth', initials: 'LR' },
];
const columns = [
  {
    id: 'title',
    header: 'Aufgabe',
    className: 'w-1/3',
    skeleton: (
      <>
        <Skeleton className="h-3.5 w-2/3" />
        <Skeleton className="mt-1 h-3 w-1/2" />
      </>
    ),
    sort: [
      { column: 'title', label: 'Aufgabe' },
      { column: 'number', label: 'Nr.' },
    ],
  },
  { id: 'status', header: 'Status', className: 'w-36' },
  { id: 'date', header: 'Termin' },
  { id: 'team', header: 'Team' },
  { id: 'progress', header: 'Fortschritt', numeric: true },
  { id: 'action', header: hiddenHeader('Aktionen'), className: 'w-16', skeleton: null },
] as const;
type Task = ReturnType<typeof exampleTasks>[number];

function Results({
  rows,
  loading,
  preview,
  finish,
}: {
  rows: Task[];
  loading: boolean;
  preview: Task | undefined;
  finish: (task: Task) => void;
}) {
  const [sort, setSort] = useState<'title' | 'number'>('title');
  const status = (
    <StatusPill domain="work" state="in_progress" wrap>
      In Ausführung
    </StatusPill>
  );
  const team = <InitialsStack people={people} limit={2} />;
  const progress = <ListProgress done={1} total={3} label="Teilschritte" />;
  const action = (task: Task) => (
    <Button variant="ghost" size="icon" label={`${task.title} abhaken`} onClick={() => finish(task)}>
      <Check />
    </Button>
  );
  const ordered = rows.toSorted((a, b) => a[sort].localeCompare(b[sort]));
  return (
    <>
      <ListPageRows composed>
        {ordered.map((task) => {
          const row = {
            subtitle: task.customer,
            status,
            link: { href: '/aufgaben' },
            meta: (
              <>
                {task.number} · Heute {progress} {team}
              </>
            ),
          };
          return loading ? (
            <ListResultSkeleton key={task.number} {...row} actions />
          ) : (
            <ListResultRow key={task.number} {...row} title={task.title} actions={action(task)} />
          );
        })}
      </ListPageRows>
      <div className="hidden md:block">
        <Table list style={{ tableLayout: 'fixed' }}>
          <ColumnsTableHeader
            columns={columns}
            {...(!loading && { sort: { currentColumn: sort, currentDirection: 'asc', onSort: setSort } })}
          />
          <TableBody>
            {loading ? (
              <SkeletonRows columns={columns} rows={rows.length} />
            ) : (
              ordered.map((task) => (
                <TableRow key={task.number} open={preview === task}>
                  <TableCell identity>
                    <div className="truncate font-semibold" title={task.title}>
                      {task.title}
                    </div>
                    <div className="truncate text-xs text-muted-foreground">
                      {task.number} · {task.customer}
                    </div>
                  </TableCell>
                  <TableCell>{status}</TableCell>
                  <TableCell>Heute</TableCell>
                  <TableCell>{team}</TableCell>
                  <TableCell numeric>
                    <div className="flex justify-end">{progress}</div>
                  </TableCell>
                  <TableCell>{action(task)}</TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>
    </>
  );
}

function useFilters() {
  const [date, setDate] = useState<Date>();
  const [member, setMember] = useState('');
  const filters = [
    {
      label: 'Team',
      icon: Users,
      value: member || 'Alle',
      fields: (id: string) => (
        <Field label="Name" htmlFor={id}>
          <Input className="h-11 md:h-9" value={member} onChange={(e) => setMember(e.target.value)} />
        </Field>
      ),
      ...(member && { clear: () => setMember('') }),
    },
    {
      label: 'Termin',
      icon: CalendarDays,
      value: date?.toLocaleDateString('de-DE') ?? 'Alle',
      fields: (id: string) => (
        <Field label="Datum von" htmlFor={id}>
          <DatePicker size="filter" id={id} value={date} onChange={setDate} />
        </Field>
      ),
      ...(date && { clear: () => setDate(undefined) }),
    },
  ];
  return {
    filters,
    member,
    date,
    clear: () => {
      setMember('');
      setDate(undefined);
    },
  };
}

function figures(total: number, count: number, onOpen: () => void) {
  return [
    {
      label: 'offen',
      value: total - count,
      family: 'waiting',
      action: { label: 'Ansehen', onClick: onOpen },
    },
    {
      label: 'heute',
      value: total,
      family: 'running',
      action: { label: 'Im Kalender', href: '/kalender' },
    },
    { label: 'erledigt', value: count, family: 'done', detail: `von ${total}` },
  ] as const;
}

type SplitState = 'ready' | 'loading' | 'empty' | 'failed' | 'long';
type AreaState = 'area' | 'area-loading' | 'area-without-sheet';
declare global {
  interface Window {
    uiContractListState?: SplitState | AreaState;
    showListResults?: () => void;
    showListTasks?: (kinds: readonly string[]) => void;
  }
}

const areas = ['Alle', 'Team', 'Ausführung', 'Verkauf', 'Betrieb'].map((label) => ({ value: label, label }));
const inbox = [
  {
    title: 'Urlaub 14.–16.12.',
    kind: 'Urlaubsantrag',
    area: 'Team',
    icon: 'vacation',
    href: '/zeiterfassung?tab=approvals',
  },
  {
    title: 'Heizungsanlage prüfen',
    kind: 'Übergabe prüfen',
    area: 'Ausführung',
    icon: 'job',
    href: '/auftraege',
  },
  {
    title: 'Rückruf vereinbaren',
    kind: 'Neue Anfrage',
    area: 'Verkauf',
    icon: 'organization',
    href: '/anfragen',
  },
] as const;
const arrival = {
  title: 'Therme ausgefallen',
  kind: 'Notfall',
  area: 'Verkauf',
  icon: 'organization',
  href: '/anfragen/neu',
} as const;

function Notice({ loading }: { loading: boolean }) {
  const row = (
    <div className="flex min-h-13 items-center gap-3 py-2 text-action">
      {loading ? (
        <Skeleton className="h-8 w-2/3" />
      ) : (
        <>
          <KindIcon kind="vacation" />
          <span className="min-w-0 flex-1">Urlaubsantrag · Kim Koch</span>
          <span className="text-xs text-muted-foreground">gestern</span>
        </>
      )}
    </div>
  );
  return <Section title="Benachrichtigungen" count={1} state={{ kind: 'ready', content: row }} />;
}

function TaskPreview({
  task,
  loading,
}: {
  task: Omit<(typeof inbox)[number] | typeof arrival, 'title'> & { title: string };
  loading: boolean;
}) {
  const label = task.icon === 'vacation' ? 'Zur Zeiterfassung' : 'Öffnen';
  return (
    <ListPreview
      loading={loading}
      heading={
        <>
          <KindIcon kind={task.icon} />
          {task.kind} · {task.area}
        </>
      }
      title={task.title}
      meta={
        loading ? (
          <div className="flex size-6.5 w-1/2 items-center">
            <Skeleton className="h-3 w-full" />
          </div>
        ) : (
          <>
            <InitialsStack people={people.slice(0, 1)} names />
            {task.icon === 'vacation' && (
              <StatusPill domain="vacation" state="pending">
                Zur Prüfung
              </StatusPill>
            )}
          </>
        )
      }
      facts={
        task.icon === 'vacation' &&
        (loading ? <Skeleton className="h-5 w-2/3" /> : 'Zeitraum · 14.12. bis 16.12.')
      }
    >
      {loading ? (
        <ButtonSkeleton>{label}</ButtonSkeleton>
      ) : (
        <Button asChild>
          <Link href={task.href}>{label}</Link>
        </Button>
      )}
    </ListPreview>
  );
}

function SplitExample({ initial }: { initial: SplitState }) {
  const [mode, setMode] = useState(initial);
  const [kinds, setKinds] = useState<readonly string[]>(inbox.map((task) => task.kind));
  useLayoutEffect(() => {
    window.showListResults = () => setMode('ready');
    window.showListTasks = setKinds;
    return () => {
      delete window.showListResults;
      delete window.showListTasks;
    };
  }, []);
  const [tab, setTab] = useState('tasks');
  const [area, setArea] = useState('Alle');
  const loading = mode === 'loading';
  const tasks = mode === 'empty' ? [] : [arrival, ...inbox].filter((task) => kinds.includes(task.kind));
  const rows = tasks.filter((task) => area === 'Alle' || task.area === area);
  const { selected, desktop, rowProps } = useListPreview(rows, (task) => task.href, `${tab} ${area}`);
  const items = [
    { value: 'tasks', label: 'Zu erledigen', count: tasks.length },
    { value: 'notes', label: 'Benachrichtigungen', short: 'Mitteilungen', count: 1 },
    { value: 'own', label: 'Meine Anträge', count: 0 },
  ];
  const value = !desktop && tab === 'own' ? 'tasks' : tab;
  const filter = (
    <div inert={loading}>
      <PageTabs label="Bereich" viewSwitch items={areas} value={area} onChange={setArea} />
    </div>
  );
  const notes = <Notice loading={loading} />;
  const title = (text: string) => (mode === 'long' ? text.repeat(10) : text);
  const list = (
    <div className="space-y-0.5">
      {rows.map((task) =>
        loading ? (
          <ListPreviewRow key={task.href} loading />
        ) : (
          <ListPreviewRow
            key={task.href}
            {...rowProps(task)}
            icon={<KindIcon kind={task.icon} />}
            title={title(task.title)}
            link={{ href: task.href }}
            kind={task.kind}
            age="gestern"
            description={title('Kim Koch')}
          />
        ),
      )}
    </div>
  );
  const results: RegionState = loading
    ? { kind: 'loading', skeleton: list }
    : value === 'notes'
      ? { kind: 'ready', content: notes }
      : value === 'own'
        ? {
            kind: 'empty',
            empty: {
              title: 'Keine eigenen Urlaubsanträge.',
              reason: 'Du hast noch keinen Urlaub beantragt.',
              nextStep: 'Das machst du in der Zeiterfassung.',
            },
          }
        : rows.length
          ? { kind: 'ready', content: list }
          : tasks.length
            ? {
                kind: 'empty',
                empty: {
                  title: 'Keine Aufgaben',
                  reason: 'Keine Aufgabe passt zu deiner Auswahl.',
                  onReset: () => setArea('Alle'),
                },
              }
            : {
                kind: 'empty',
                empty: {
                  title: 'Alles erledigt.',
                  reason: 'Keine Aufgabe wartet auf dich; neue erscheinen hier sofort.',
                  done: true,
                },
              };
  const preview = loading ? inbox[0] : selected;
  if (mode === 'failed')
    return (
      <ListPage title="Aufgaben">
        <Section
          state={{
            kind: 'failed',
            message: 'Die Aufgaben konnten nicht geladen werden.',
            retry: () => setMode('ready'),
          }}
        />
      </ListPage>
    );
  return (
    <ListPage
      title="Aufgaben"
      summary={loading ? null : <>{tasks.length} offen · 1 neue Benachrichtigung</>}
      phoneSummary={
        loading ? null : (
          <span className="flex items-center gap-1.5">
            <FigureMarker family="waiting" />
            {tasks.length} offen
          </span>
        )
      }
    >
      <ListPageSplit
        tabs={
          <PageTabs
            label="Aufgaben"
            items={items}
            {...(!desktop && { omit: 'own' })}
            {...(loading ? { loading: true } : { value, onChange: setTab })}
          />
        }
        filters={value === 'tasks' && filter}
        phoneFilter={
          value === 'tasks' && (
            <ListFilters
              loading={loading}
              filters={[{ label: 'Bereich', value: area, icon: Layers, fields: () => filter }]}
            />
          )
        }
        results={results}
        detail={
          value === 'tasks' &&
          preview && <TaskPreview task={{ ...preview, title: title(preview.title) }} loading={loading} />
        }
        notes={value === 'tasks' && notes}
      />
    </ListPage>
  );
}

export function ListExample(props: { initial?: 'ready' | 'loading' | 'failed' | 'empty' }) {
  const state = window.uiContractListState;
  if (state === 'area' || state === 'area-loading' || state === 'area-without-sheet')
    return <AreaExample loading={state === 'area-loading'} sheet={state !== 'area-without-sheet'} />;
  return state ? <SplitExample initial={state} /> : <TableExample {...props} />;
}

/** One list for every page of the example's area. */
const AREA_LINKS = [
  { href: '/ui-contracts/ausgang', label: 'Ausgang' },
  { href: '/ui-contracts', label: 'Eingang', exact: true },
  { href: '/ui-contracts/offene-posten', label: 'Offene Posten' },
];
const INVOICES = [
  { supplier: 'Fliesenkontor Beispiel GmbH', number: 'FB-88120', open: true },
  { supplier: 'Rohr & Ventil Muster KG', number: '2026/11873', open: true, twin: 'RV-2026-12-0004711-A' },
  { supplier: 'Gerüstbau Musterstadt', number: 'GA-5520', open: false },
];
const INVOICE_STATES = [
  { value: 'open', label: 'Zu prüfen' },
  { value: 'disputed', label: 'Strittig' },
  { value: 'all', label: 'Alle' },
];
const invoiceColumns = [
  { id: 'supplier', header: 'Lieferant' },
  { id: 'number', header: 'Rechnungsnummer', className: 'w-56' },
  { id: 'status', header: 'Status', className: 'w-36' },
] as const;

/** A list of an area: links above it, no tabs, its filter beside the search. It opens on what is left to do. */
function AreaExample({ loading = false, sheet = true }: { loading?: boolean; sheet?: boolean }) {
  const [state, setState] = useState('open');
  const [search, setSearch] = useState('');
  const filters = [
    {
      label: 'Status',
      icon: CircleDashed,
      value: INVOICE_STATES.find(({ value }) => value === state)?.label ?? '',
      opensNarrowed: state === 'open',
      fields: () => <RadioGroup options={INVOICE_STATES} value={state} onChange={setState} />,
      ...(state === 'disputed' && { clear: () => setState('open') }),
    },
  ];
  const rows = INVOICES.filter(
    ({ supplier, open }) =>
      (state === 'all' || open === (state === 'open')) &&
      supplier.toLowerCase().includes(search.toLowerCase()),
  );
  const status = (open: boolean) => (
    <StatusPill domain="invoice" state={open ? 'submitted' : 'storniert'}>
      {open ? 'Zu prüfen' : 'Strittig'}
    </StatusPill>
  );
  const twin = (number: string | undefined) =>
    number && (
      <Marker name="review" secondary wrap>
        Vielleicht doppelt: {number}
      </Marker>
    );
  const results = (
    <>
      <ListPageRows composed>
        {rows.map(({ supplier, number, open, ...row }) =>
          loading ? (
            <ListResultSkeleton key={number} status={status(open)} meta={number} />
          ) : (
            <ListResultRow
              key={number}
              title={supplier}
              link={{ href: '/rechnungen' }}
              status={status(open)}
              meta={
                <>
                  {number} {twin(row.twin)}
                </>
              }
            />
          ),
        )}
      </ListPageRows>
      <div className="hidden md:block">
        <Table list>
          <ColumnsTableHeader columns={invoiceColumns} />
          <TableBody>
            {loading ? (
              <SkeletonRows columns={invoiceColumns} rows={rows.length} />
            ) : (
              rows.map(({ supplier, number, open, ...row }) => (
                <TableRow key={number}>
                  <TableCell identity>
                    <div className="font-semibold">{supplier}</div>
                    {twin(row.twin)}
                  </TableCell>
                  <TableCell>{number}</TableCell>
                  <TableCell>{status(open)}</TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>
    </>
  );
  const primary = { label: 'Rechnung hochladen', docked: true };
  const page = {
    title: 'Rechnungen',
    nav: <AreaNav items={AREA_LINKS} ariaLabel="Rechnungsbereiche" />,
    summary: loading ? null : '2 zu prüfen, 1 strittig',
    phoneRefresh: { label: 'Rechnungen aktualisieren' },
  };
  const content = (
    <ListPageContent
      search={{
        label: 'Rechnungen durchsuchen',
        placeholder: 'Nummer, Lieferant…',
        refresh: 'Rechnungen aktualisieren',
        ...(loading ? { loading: true } : { value: search, onChange: setSearch }),
      }}
      {...(sheet && { phoneFilter: <ListFilterSheet filters={filters} loading={loading} /> })}
      filters={<ListFilters filters={filters} loading={loading} />}
      chips={<ListFilterChips filters={filters} />}
      results={loading ? { kind: 'loading', skeleton: results } : { kind: 'ready', content: results }}
    />
  );
  return loading ? (
    <ListPageSkeleton {...page} primary={primary}>
      {content}
    </ListPageSkeleton>
  ) : (
    <ListPage
      {...page}
      icon="upload"
      primary={{ ...primary, kind: 'action', onClick: () => setState('open') }}
    >
      {content}
    </ListPage>
  );
}

function TableExample({ initial = 'ready' }: { initial?: 'ready' | 'loading' | 'failed' | 'empty' }) {
  const [tasks] = useState(exampleTasks);
  const [mode, setMode] = useState(initial);
  const [value, setValue] = useState(initial === 'empty' ? 'closed' : 'open');
  const [search, setSearch] = useState('');
  const { filters, member, date, clear } = useFilters();
  const [done, setDone] = useState<Task[]>([]);
  const [show, setShow] = useState(true);
  const loading = mode === 'loading';
  const items = [
    { value: 'open', label: 'Offen', count: tasks.length - done.length, hidePhoneCount: true },
    { value: 'closed', label: 'Erledigt', count: done.length, hidePhoneCount: true },
  ];
  const rows = tasks.filter(
    (task) =>
      (!date || date <= new Date('2026-12-22T23:00:00Z')) &&
      done.includes(task) === (value === 'closed') &&
      task.title.toLowerCase().includes(search.toLowerCase()) &&
      people.some((person) => person.name.toLowerCase().includes(member.toLowerCase())),
  );
  const preview = show && mode === 'ready' ? rows[0] : undefined;
  const reset = () => {
    setSearch('');
    clear();
    setValue('open');
    setMode('ready');
    setShow(true);
  };
  const results = (
    <Results
      rows={rows}
      loading={loading}
      preview={preview}
      finish={(task) => setDone(done.includes(task) ? done.filter((item) => item !== task) : [...done, task])}
    />
  );
  const Frame = loading ? ListPageSkeleton : ListPage;
  return (
    <Frame
      title="Aufgaben"
      phoneRefresh={{ label: 'Aufgaben aktualisieren' }}
      summary={
        loading ? null : (
          <>
            {tasks.length} Aufgaben
            {rows.length !== tasks.length && (member || search || date) && (
              <>
                {' '}
                · <ListRange total={rows.length} />
              </>
            )}
          </>
        )
      }
      primary={
        loading
          ? { kind: 'loading', label: 'Aufgabe anlegen', docked: true }
          : { kind: 'action', label: 'Aufgabe anlegen', onClick: reset, docked: true }
      }
    >
      <ListPageContent
        figures={
          <ListFigures loading={loading} items={figures(tasks.length, done.length, () => setValue('open'))} />
        }
        tabs={
          loading
            ? { label: 'Aufgabenstatus', items, loading: true }
            : { label: 'Aufgabenstatus', items, value, onChange: setValue }
        }
        search={{
          label: 'Aufgaben durchsuchen',
          placeholder: 'Aufgabe suchen…',
          refresh: 'Aufgaben aktualisieren',
          ...(loading ? { loading: true } : { value: search, onChange: setSearch }),
        }}
        phoneFilter={
          loading ? (
            <ListFilterSheetSkeleton count={filters.filter((filter) => filter.clear).length} />
          ) : (
            <ListFilterSheet filters={filters} />
          )
        }
        filters={loading ? <ListFiltersSkeleton filters={filters} /> : <ListFilters filters={filters} />}
        chips={
          <ListFilterChips
            filters={filters}
            reset={
              <Button variant="link" onClick={reset}>
                Alle zurücksetzen
              </Button>
            }
          />
        }
        {...(loading && { detail: <ListPreviewSkeleton /> })}
        {...(preview && {
          detail: (
            <ListPreview
              number={preview.number}
              title={preview.title}
              onClose={() => setShow(false)}
              href="/aufgaben"
              meta={
                <>
                  <StatusPill domain="work" state="in_progress" wrap>
                    In Ausführung
                  </StatusPill>
                  {preview.customer}
                </>
              }
              facts={
                <div className="grid gap-1.5 text-action">
                  <div className="flex items-center gap-2">
                    <MapPin className="size-4" />
                    Gartenstraße 14
                  </div>
                  <div className="flex items-center gap-2">
                    <CalendarDays className="size-4" />
                    Heute
                  </div>
                </div>
              }
            >
              <Section
                title="Team"
                state={{ kind: 'ready', content: <InitialsStack names people={people} /> }}
              />
              <Section
                title="Fortschritt"
                state={{ kind: 'ready', content: <ListProgress done={1} total={3} label="Teilschritte" /> }}
              />
            </ListPreview>
          ),
        })}
        results={
          loading
            ? { kind: 'loading', skeleton: results }
            : mode === 'failed'
              ? { kind: 'failed', message: 'Die Aufgaben konnten nicht geladen werden.', retry: reset }
              : rows.length
                ? { kind: 'ready', content: results }
                : {
                    kind: 'empty',
                    empty: {
                      title: 'Keine Aufgaben',
                      reason: 'Keine Aufgabe passt zu deiner Auswahl.',
                      onReset: reset,
                    },
                  }
        }
      />
    </Frame>
  );
}

export function FoundationList() {
  const [initial, setInitial] = useState<'ready' | 'empty' | 'failed'>('ready');
  return (
    <Group
      title="Listenseite"
      note="Am Handy steht die Suche über den Reitern und die Hauptaktion unter der Liste."
    >
      <PageTabs
        viewSwitch
        label="Beispielzustand"
        items={
          [
            { value: 'ready', label: 'Liste' },
            { value: 'empty', label: 'Leer' },
            { value: 'failed', label: 'Fehler' },
          ] as const
        }
        value={initial}
        onChange={setInitial}
      />
      <ListExample key={initial} initial={initial} />
      <ListExample initial="loading" />
    </Group>
  );
}
