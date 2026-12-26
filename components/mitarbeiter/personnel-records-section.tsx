'use client';

import { PreviewTrigger, type PersonPreview } from './personnel-preview';
import { rowIntentPrefetch } from '@/lib/ui/row-intent';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ContactRound } from 'lucide-react';

import { ListResultRow } from '@/components/shared/list-rows';
import { SectionTitle } from '@/components/shared/section-title';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { AccessStateBadge, EmploymentStateBadge } from '@/components/mitarbeiter/personnel-state-badges';
import {
  EMPLOYMENT_TYPE_LABELS,
  formatEmployeeRecordName,
  getAccessState,
  getEmploymentState,
} from '@/lib/personnel/types';
import type { PersonnelListEntry } from '@/lib/personnel/record-read-actions';
import { formatBerlin, formatGermanDate } from '@/lib/utils';

interface PersonnelRecordsSectionProps {
  rows: PersonnelRow[];
  preview: PersonPreview;
}

/** Planned first, then active, then exited; by name within a state. */
export function personnelRows(
  entries: PersonnelListEntry[],
  profileNames: Record<string, string>,
  memberIds: string[] | null,
) {
  // When membership is unknown only records without a login are certainly separate.
  const members = memberIds && new Set(memberIds);
  return entries
    .filter(({ record }) => !record.userId || (members && !members.has(record.userId)))
    .sort((a, b) => {
      const stateOrder = { geplant: 0, aktiv: 1, ausgeschieden: 2 } as const;
      const stateA = getEmploymentState(a.record);
      const stateB = getEmploymentState(b.record);
      if (stateOrder[stateA] !== stateOrder[stateB]) {
        return stateOrder[stateA] - stateOrder[stateB];
      }
      return formatEmployeeRecordName(a.record, profileNames[a.record.id]).localeCompare(
        formatEmployeeRecordName(b.record, profileNames[b.record.id]),
        'de',
      );
    })
    .map((entry) => personnelRow(entry, profileNames[entry.record.id]));
}

/** What one record's row shows; the table and the phone list place the same parts. */
function personnelRow(
  { record, hasPendingInvite, loginDeleted, currentCondition }: PersonnelListEntry,
  profileName: string | undefined,
) {
  return {
    id: record.id,
    href: `/mitarbeiter/${record.id}`,
    name: formatEmployeeRecordName(record, profileName),
    number: record.employeeNumber,
    state: <EmploymentStateBadge state={getEmploymentState(record)} />,
    access: <AccessStateBadge state={getAccessState(record, hasPendingInvite, loginDeleted)} />,
    type: currentCondition && EMPLOYMENT_TYPE_LABELS[currentCondition.employmentType],
    entryDate: record.entryDate,
    exitDate: record.exitDate,
  };
}

type PersonnelRow = ReturnType<typeof personnelRow>;

function PersonnelPhoneRow({ row }: { row: PersonnelRow }) {
  const dates = [
    row.entryDate && `Eintritt: ${formatBerlin(row.entryDate, 'shortYearDate')}`,
    row.exitDate && `Austritt: ${formatBerlin(row.exitDate, 'shortYearDate')}`,
  ];
  return (
    <ListResultRow
      title={row.name}
      link={{ href: row.href, title: row.name }}
      status={row.state}
      subtitle={[row.number, row.type].filter(Boolean).join(' · ')}
      meta={
        <>
          {row.access}
          <span className="tabular-nums">{dates.filter(Boolean).join(' · ')}</span>
        </>
      }
    />
  );
}

function PersonnelTableRow({ row, preview }: { row: PersonnelRow; preview: PersonPreview }) {
  const router = useRouter();
  const { href } = row;
  return (
    <TableRow
      interactive
      open={preview?.id === row.id}
      onClick={() => (preview ? preview.choose(row.id) : router.push(href))}
      {...rowIntentPrefetch(() => router.prefetch(href))}
    >
      <TableCell identity className="max-w-0">
        {/* A real link inside the clickable row for keyboard users and middle-click. */}
        <Link
          href={href}
          title={row.name}
          onClick={(event) => event.stopPropagation()}
          className="block truncate rounded-sm font-semibold hover:underline focus-control"
        >
          {row.name}
        </Link>
        <div className="truncate text-xs tabular-nums text-muted-foreground">
          <PreviewTrigger row={row} preview={preview}>
            {row.number || '—'}
          </PreviewTrigger>
        </div>
      </TableCell>
      <TableCell>{row.state}</TableCell>
      <TableCell>{row.access}</TableCell>
      <TableCell>{row.type ?? '—'}</TableCell>
      <TableCell className="tabular-nums">{formatGermanDate(row.entryDate, { empty: '—' })}</TableCell>
      <TableCell className="tabular-nums">{formatGermanDate(row.exitDate, { empty: '—' })}</TableCell>
    </TableRow>
  );
}

/**
 * Personnel records that are not active members: future starters and personnel
 * without app access, plus exited people whose membership was removed. Active
 * members stay in the members table above.
 */
export function PersonnelRecordsSection({ rows, preview }: PersonnelRecordsSectionProps) {
  // Hidden while empty: everybody is an active member and stands in the table above.
  if (rows.length === 0) return null;

  return (
    <section className="mt-7.5">
      <SectionTitle
        as="h2"
        icon={<ContactRound className="size-4 text-muted-foreground" />}
        className="mb-1 text-foreground"
      >
        Weiteres Personal
      </SectionTitle>
      <p className="mb-2.5 text-xs text-muted-foreground">
        Zukünftige und ehemalige Mitarbeiter sowie Personal ohne App-Zugang.
      </p>
      <div className="divide-y md:hidden">
        {rows.map((row) => (
          <PersonnelPhoneRow key={row.id} row={row} />
        ))}
      </div>
      <div className="hidden md:block">
        <Table list>
          <TableHeader>
            <TableRow>
              <TableHead className="min-w-56">Name</TableHead>
              <TableHead className="w-36">Status</TableHead>
              <TableHead className="w-36">Zugang</TableHead>
              <TableHead className="w-40">Beschäftigungsart</TableHead>
              <TableHead className="w-28">Eintritt</TableHead>
              <TableHead className="w-28">Austritt</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => (
              <PersonnelTableRow preview={preview} key={row.id} row={row} />
            ))}
          </TableBody>
        </Table>
      </div>
    </section>
  );
}
