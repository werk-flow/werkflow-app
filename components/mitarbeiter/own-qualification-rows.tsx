import { PhoneRow, RowsOrTable } from '@/components/mitarbeiter/own-qualification-frame';
import { Badge, StatusPill } from '@/components/ui/badge';
import { ListRow } from '@/components/ui/list-row';
import { TableCell, TableRow } from '@/components/ui/table';
import { getCapabilityKindLabel, type OwnQualificationProfile } from '@/lib/qualifications/types';
import { formatGermanDate } from '@/lib/utils';

type OwnQualification = OwnQualificationProfile['capabilities'][number];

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

/** A qualification opens nothing, so no row hovers. */
export function OwnQualificationRows({
  capabilities,
  today,
}: Pick<OwnQualificationProfile, 'capabilities'> & { today: string }) {
  return (
    <RowsOrTable
      rows={capabilities.map(({ definition, record }) => (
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
      table={capabilities.map(({ definition, record }) => (
        <TableRow key={record.id} data-testid="own-qualification-card" data-capability-name={definition.name}>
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
    />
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
