import type { ReactNode } from 'react';
import { ListPageRows } from '@/components/shared/list-page';
import { SectionTitle } from '@/components/shared/section-title';
import { Badge, StatusPill } from '@/components/ui/badge';
import { ListRow } from '@/components/ui/list-row';
import { Skeleton } from '@/components/ui/skeleton';
import { ColumnsTableHeader, SkeletonRows, type SkeletonColumn } from '@/components/ui/skeleton-table';
import { Table, TableBody, TableCell, TableRow } from '@/components/ui/table';
import { getCapabilityKindLabel, type OwnQualificationProfile } from '@/lib/qualifications/types';
import { formatGermanDate } from '@/lib/utils';

type OwnQualification = OwnQualificationProfile['capabilities'][number];

const pill = <Skeleton className="h-[22px] w-16 rounded-sm" />;
const badges = (
  <>
    <Skeleton className="h-[22px] w-28 rounded-sm" />
    <Skeleton className="h-[22px] w-32 rounded-sm" />
  </>
);

const COLUMNS: readonly SkeletonColumn[] = [
  {
    id: 'name',
    header: 'Qualifikation',
    skeleton: (
      <>
        <Skeleton className="my-0.5 h-4 w-48" />
        <Skeleton className="my-0.5 h-3 w-24" />
      </>
    ),
  },
  // Second, as on the other lists: a tablet scrolls the table, and the state must show without that.
  { id: 'status', header: 'Status', skeleton: pill },
  { id: 'validity', header: 'Gültigkeit', skeleton: <Skeleton className="h-4 w-32" /> },
  {
    id: 'proof',
    header: 'Bestätigung',
    skeleton: <div className="flex flex-wrap gap-1.5">{badges}</div>,
  },
];

/**
 * The columns' widths, never their content's: the same while loading and with every state. Each minimum
 * holds its widest text, so a tablet narrows the name first and then scrolls.
 */
const WIDTHS = [
  { width: '44%', minWidth: '14rem' },
  { width: '10rem', minWidth: '10rem' },
  { width: '10.5rem', minWidth: '10.5rem' },
  { width: '12.875rem', minWidth: '12.875rem' },
] as const;

/** Both dates stay whole; a narrow column breaks between them. */
function Validity({ record }: Pick<OwnQualification, 'record'>) {
  return (
    <>
      <span className="whitespace-nowrap">Gültig ab {formatGermanDate(record.validFrom)}</span>
      {record.validUntil && (
        <>
          {' '}
          <span className="whitespace-nowrap">bis {formatGermanDate(record.validUntil)}</span>
        </>
      )}
    </>
  );
}

/** Only a certificate is confirmed and has evidence. */
function ProofBadges({ record }: Pick<OwnQualification, 'record'>) {
  return (
    <>
      <Badge variant="secondary">
        {record.confirmationStatus === 'confirmed' ? 'Intern bestätigt' : 'Intern nicht bestätigt'}
      </Badge>
      <Badge variant="secondary">
        Nachweis:{' '}
        {record.evidenceState === 'received'
          ? 'erhalten'
          : record.evidenceState === 'pending'
            ? 'ausstehend'
            : 'nicht erforderlich'}
      </Badge>
    </>
  );
}

/** The last day of a validity still counts. */
function OwnValidityPill({ record, today }: Pick<OwnQualification, 'record'> & { today: string }) {
  const expired = Boolean(record.validUntil && record.validUntil < today);
  const future = record.validFrom > today;
  return (
    <StatusPill domain="ownQualification" state={expired ? 'expired' : future ? 'future' : 'valid'}>
      {expired ? 'Abgelaufen' : future ? 'Noch nicht gültig' : 'Gültig'}
    </StatusPill>
  );
}

function PhoneRow({ title, status, lines }: Record<'title' | 'status' | 'lines', ReactNode>) {
  return (
    <>
      <div className="flex items-start justify-between gap-3">
        {title}
        {status}
      </div>
      {lines}
    </>
  );
}

function QualificationTable({ children }: { children: ReactNode }) {
  return (
    <div className="hidden md:block">
      <Table list scrollLabel="Meine Qualifikationen">
        <colgroup>
          {WIDTHS.map((width, index) => (
            <col key={index} style={width} />
          ))}
        </colgroup>
        <ColumnsTableHeader columns={COLUMNS} />
        <TableBody>{children}</TableBody>
      </Table>
    </div>
  );
}

/** Rows on the phone, a table from the tablet up. A qualification opens nothing, so no row hovers. */
export function OwnQualificationRows({
  capabilities,
  today,
}: Pick<OwnQualificationProfile, 'capabilities'> & { today: string }) {
  return (
    <>
      <ListPageRows composed>
        {capabilities.map(({ definition, record }) => (
          <ListRow
            key={record.id}
            variant="result"
            data-testid="own-qualification-card"
            data-capability-name={definition.name}
          >
            <PhoneRow
              title={<span className="min-w-0 font-semibold wrap-anywhere">{definition.name}</span>}
              status={<OwnValidityPill record={record} today={today} />}
              lines={
                <>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {getCapabilityKindLabel(definition.kind)}
                  </p>
                  <p className="mt-0.5 text-xs tabular-nums text-muted-foreground">
                    <Validity record={record} />
                  </p>
                  {definition.kind === 'certification' && (
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      <ProofBadges record={record} />
                    </div>
                  )}
                </>
              }
            />
          </ListRow>
        ))}
      </ListPageRows>
      <QualificationTable>
        {capabilities.map(({ definition, record }) => (
          <TableRow
            key={record.id}
            data-testid="own-qualification-card"
            data-capability-name={definition.name}
          >
            <TableCell>
              <p className="font-semibold wrap-anywhere">{definition.name}</p>
              <p className="text-xs text-muted-foreground">{getCapabilityKindLabel(definition.kind)}</p>
            </TableCell>
            <TableCell>
              <OwnValidityPill record={record} today={today} />
            </TableCell>
            <TableCell className="tabular-nums">
              <Validity record={record} />
            </TableCell>
            <TableCell>
              {definition.kind === 'certification' ? (
                <div className="flex flex-wrap gap-1.5">
                  <ProofBadges record={record} />
                </div>
              ) : (
                <span className="text-muted-foreground">—</span>
              )}
            </TableCell>
          </TableRow>
        ))}
      </QualificationTable>
    </>
  );
}

export function OwnQualificationRowsSkeleton() {
  return (
    <>
      <ListPageRows composed>
        {Array.from({ length: 3 }, (_, index) => (
          <ListRow key={index} variant="result" skeleton>
            <PhoneRow
              title={<Skeleton className="my-0.5 h-5 w-1/2" />}
              status={pill}
              lines={
                <>
                  <Skeleton className="mt-1 h-3 w-24" />
                  <Skeleton className="mt-1.5 h-3 w-48" />
                  <div className="mt-2 flex flex-wrap gap-1.5">{badges}</div>
                </>
              }
            />
          </ListRow>
        ))}
      </ListPageRows>
      <QualificationTable>
        <SkeletonRows columns={COLUMNS} rows={3} />
      </QualificationTable>
    </>
  );
}

/** A long name wraps inside its badge instead of leaving the page. */
export function OwnTeamNames({ names }: { names: readonly string[] }) {
  return (
    <div className="flex flex-wrap gap-2">
      {names.map((name) => (
        <Badge key={name} variant="secondary" className="max-w-full shrink whitespace-normal wrap-anywhere">
          {name}
        </Badge>
      ))}
    </div>
  );
}

export function OwnTeamNamesSkeleton() {
  return (
    <div className="flex flex-wrap gap-2">
      <Skeleton className="h-[22px] w-24 rounded-sm" />
      <Skeleton className="h-[22px] w-20 rounded-sm" />
    </div>
  );
}

/** The two sections under their headings and the note below them, for the page and its skeleton. */
export function OwnQualificationSections({
  teams,
  qualifications,
}: Record<'teams' | 'qualifications', ReactNode>) {
  return (
    <>
      <section>
        <SectionTitle as="h2" className="mb-2.5 text-foreground">
          Meine Teams
        </SectionTitle>
        {teams}
      </section>
      <section className="not-first:mt-7.5">
        <SectionTitle as="h2" className="mb-2.5 text-foreground">
          Meine Qualifikationen
        </SectionTitle>
        {qualifications}
        <p className="mt-4 text-xs text-muted-foreground">
          Die Angaben dienen der internen Planung. Sie sind keine rechtliche Bewertung deiner
          Einsatzberechtigung.
        </p>
      </section>
    </>
  );
}
