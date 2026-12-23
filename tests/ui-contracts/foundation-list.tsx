import { CalendarDays, Check, MapPin, Users } from 'lucide-react';
import { useState } from 'react';
import { Section } from '@/components/shared/section';
import { PageTabs } from '@/components/ui/page-tabs';
import { ListFigures } from '@/components/shared/list-figures';
import { ListFilterChips, ListFilters, ListFilterSheet } from '@/components/shared/list-filters';
import { ListPage, ListPageContent } from '@/components/shared/list-page';
import { ListPageRows, ListPageSkeleton } from '@/components/shared/list-page-frame';
import { ListResultSkeleton } from '@/components/shared/list-result-frame';
import { ListRange } from '@/components/shared/list-pagination';
import { ListPreview, ListPreviewSkeleton, ListResultRow } from '@/components/shared/list-rows';
import { InitialsStack } from '@/components/ui/avatar';
import { StatusPill } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { Button } from '@/components/ui/button';
import { DatePicker } from '@/components/ui/date-picker';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { ListProgress } from '@/components/ui/progress';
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

export function ListExample({ initial = 'ready' }: { initial?: 'ready' | 'loading' | 'failed' | 'empty' }) {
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
        phoneFilter={<ListFilterSheet filters={filters} loading={loading} />}
        filters={<ListFilters filters={filters} loading={loading} />}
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
