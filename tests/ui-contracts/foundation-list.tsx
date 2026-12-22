import { CalendarDays, Check, Users } from 'lucide-react';
import { useState } from 'react';
import { Section } from '@/components/shared/section';
import { PageTabs } from '@/components/ui/page-tabs';
import { ListFigures } from '@/components/shared/list-figures';
import { ListFilterChips, ListFilters, ListFilterSheet } from '@/components/shared/list-filters';
import { ListPage, ListPageContent, ListPageRows } from '@/components/shared/list-page';
import { ListRange } from '@/components/shared/list-pagination';
import {
  ListPreview,
  ListPreviewSkeleton,
  ListResultRow,
  ListRowSkeleton,
} from '@/components/shared/list-rows';
import { InitialsStack } from '@/components/ui/avatar';
import { StatusPill } from '@/components/ui/badge';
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
    sort: [
      { column: 'title', label: 'Aufgabe' },
      { column: 'number', label: 'Nr.' },
    ],
  },
  { id: 'status', header: 'Status' },
  { id: 'date', header: 'Termin' },
  { id: 'team', header: 'Team' },
  { id: 'progress', header: 'Fortschritt', numeric: true },
  { id: 'action', header: hiddenHeader('Aktionen'), action: true, skeleton: null },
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
        {ordered.map((task) =>
          loading ? (
            <ListRowSkeleton key={task.number} />
          ) : (
            <ListResultRow
              key={task.number}
              title={task.title}
              subtitle={task.customer}
              status={status}
              link={{ href: '/aufgaben' }}
              meta={
                <>
                  {task.number} · Heute {progress} {team}
                </>
              }
              actions={action(task)}
            />
          ),
        )}
      </ListPageRows>
      <div className="hidden md:block">
        <Table list>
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
                  <TableCell className="max-w-0 w-1/3">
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
                  <TableCell numeric>{progress}</TableCell>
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
          <Input value={member} onChange={(e) => setMember(e.target.value)} />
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
          <DatePicker id={id} value={date} onChange={setDate} />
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
  return (
    <ListPage
      title="Aufgaben"
      summary={
        loading ? null : (
          <>
            {tasks.length} Aufgaben
            {(member || search || date) && (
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
            >
              {preview.customer}
              <Section
                title="Team"
                state={{ kind: 'ready', content: <InitialsStack names people={people} /> }}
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
    </ListPage>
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
