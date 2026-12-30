'use client';

import { useState } from 'react';

import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { ListRow } from '@/components/ui/list-row';
import { OpeningDateDialog } from '@/components/zeiterfassung/time-account-opening-corrections';
import { TimeAccountAdjustmentDialog } from '@/components/zeiterfassung/time-account-settings-forms';
import type { TimeAccountSettingsData } from '@/lib/time-accounts/queries';
import { formatMinutes } from '@/lib/time-accounts/presentation';
import { formatGermanDate } from '@/lib/utils';

type Account = TimeAccountSettingsData['accounts'][number];
type Correction = 'balance' | 'openedOn';

/** One opened account. The opening date, its history and its correction are the Admin's. */
function AccountRow({
  account,
  isAdmin,
  onCorrect,
}: {
  account: Account;
  isAdmin: boolean;
  onCorrect: (correction: Correction) => void;
}) {
  const nameId = `time-account-${account.id}`;
  return (
    <ListRow
      variant="result"
      className="flex flex-col gap-x-4 gap-y-2 md:flex-row md:items-center md:justify-between"
    >
      <div className="min-w-0 text-xs text-muted-foreground wrap-anywhere">
        <p id={nameId} className="text-sm font-semibold text-foreground">
          {account.employeeName}
        </p>
        <p className="text-action">
          Saldo {formatMinutes(account.currentBalanceMinutes)}
          {isAdmin && ` · Eröffnet am ${formatGermanDate(account.openedOn)}`}
        </p>
        {isAdmin &&
          account.openingCorrections.map((correction) => (
            <p key={correction.id}>
              Korrigiert von {formatGermanDate(correction.previousOpenedOn)} auf{' '}
              {formatGermanDate(correction.correctedOpenedOn)} · {correction.reason}
            </p>
          ))}
        {isAdmin && !account.canCorrectOpenedOn && (
          <p>Ein abgeschlossener Monat hängt von diesem Datum ab.</p>
        )}
      </div>
      <div className="flex flex-wrap gap-2 md:shrink-0">
        <Button
          type="button"
          variant="outline"
          size="sm"
          aria-describedby={nameId}
          onClick={() => onCorrect('balance')}
        >
          Zeitkonto korrigieren
        </Button>
        {isAdmin && account.canCorrectOpenedOn && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            aria-describedby={nameId}
            onClick={() => onCorrect('openedOn')}
          >
            Datum korrigieren
          </Button>
        )}
      </div>
    </ListRow>
  );
}

/** Every opened account. Correcting its balance or its opening date opens a dialog from its row. */
export function TimeAccountList({
  accounts,
  today,
  suggestedStartDate,
  isAdmin,
  hasEmployees = true,
}: {
  accounts: TimeAccountSettingsData['accounts'];
  today: string;
  suggestedStartDate: string;
  isAdmin: boolean;
  hasEmployees?: boolean;
}) {
  // Each opening starts a new draft. The closed dialog stays mounted for its exit and the way back of the focus.
  const [draft, setDraft] = useState<{ id: number; accountId: string; correction: Correction } | null>(null);
  const [open, setOpen] = useState(false);
  if (accounts.length === 0)
    return (
      <EmptyState
        size="compact"
        title="Noch keine Zeitkonten."
        reason="Korrigieren kannst du erst ein eröffnetes Zeitkonto."
        nextStep={
          !isAdmin
            ? 'Zeitkonten eröffnet der Admin.'
            : hasEmployees
              ? 'Eröffne die ersten im Bereich darüber.'
              : 'Lege zuerst Mitarbeitende an.'
        }
      />
    );
  // Read from the current accounts, so an open dialog shows a balance another session changed.
  const account = accounts.find(({ id }) => id === draft?.accountId);
  return (
    <>
      <div className="divide-y">
        {accounts.map((row) => (
          <AccountRow
            key={row.id}
            account={row}
            isAdmin={isAdmin}
            onCorrect={(correction) => {
              setDraft((previous) => ({ id: (previous?.id ?? 0) + 1, accountId: row.id, correction }));
              setOpen(true);
            }}
          />
        ))}
      </div>
      {draft && account && draft.correction === 'balance' && (
        <TimeAccountAdjustmentDialog
          key={draft.id}
          account={account}
          today={today}
          isAdmin={isAdmin}
          open={open}
          onOpenChange={setOpen}
        />
      )}
      {draft && account && draft.correction === 'openedOn' && (
        <OpeningDateDialog
          key={draft.id}
          account={account}
          suggestedStartDate={suggestedStartDate}
          open={open}
          onOpenChange={setOpen}
        />
      )}
    </>
  );
}
