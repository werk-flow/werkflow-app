'use client';

import { useState, type FormEvent } from 'react';

import { useBanner } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { DatePicker } from '@/components/ui/date-picker';
import { Field } from '@/components/ui/field';
import { InlinePending } from '@/components/ui/inline-pending';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useSuggestedDate } from '@/components/zeiterfassung/time-account-date-field';
import { useServerAction } from '@/hooks/use-server-action';
import { describeFailure } from '@/lib/action-messages';
import { saveStandbyRule } from '@/lib/time-tracking/standby-rule-actions';
import type { StandbyRuleHistoryLine, StandbyRuleSettings } from '@/lib/time-tracking/standby-rule-read';
import { formatBerlinDateTime, formatGermanDate, toLocalDateString } from '@/lib/utils';
import { focusFirstInvalidField } from '@/lib/ui/field-validation';

const RULE_LABELS = {
  counts: 'Zählt als Arbeitszeit',
  doesNotCount: 'Zählt nicht als Arbeitszeit',
} as const;

const ERROR_MESSAGES = {
  forbidden: 'Nur der Admin kann diese Regel ändern.',
  invalid_date: 'Bitte wähle ein gültiges Datum.',
  date_too_early: 'Wähle ein Datum nach dem 1. Januar 1970.',
  organization_changed: 'Inzwischen ist eine andere Organisation aktiv. Lade die Seite neu.',
  period_closed:
    'In diesem Zeitraum ist ein Monat abgeschlossen. Wähle ein Datum nach dem letzten abgeschlossenen Monat.',
  no_changes: 'Ab diesem Datum gilt die Regel schon so.',
  settings_changed: 'Die Regel wurde gerade woanders geändert. Lade die Seite neu und versuche es erneut.',
  history_full:
    'Der Verlauf hat schon 500 Umstellungen, mehr nimmt er nicht auf. Der Support hilft dir gern weiter.',
  update_failed: 'Die Bereitschaftsregel konnte nicht gespeichert werden.',
} satisfies Record<string, string>;

const DATE_FIELD_ID = 'standby-rule-effective-from';

function ruleLabel(countsAsWorkingTime: boolean): string {
  return countsAsWorkingTime ? RULE_LABELS.counts : RULE_LABELS.doesNotCount;
}

function HistoryLine({ line }: { line: StandbyRuleHistoryLine }) {
  if (line.carriedOver) {
    return (
      <li className="py-2">
        <span className="font-medium">Seit Beginn: {ruleLabel(line.countsAsWorkingTime)}</span>
        <span className="block text-muted-foreground">Aus der bisherigen Zeiterfassung übernommen.</span>
      </li>
    );
  }
  const before =
    line.previousCountsAsWorkingTime === null ? null : ruleLabel(line.previousCountsAsWorkingTime);
  return (
    <li className="py-2">
      <span className="font-medium">
        Ab {formatGermanDate(line.effectiveFrom)}: {ruleLabel(line.countsAsWorkingTime)}
      </span>
      <span className="block text-muted-foreground">
        {before ? `Vorher: ${before}. ` : ''}
        Geändert von {line.recordedByName ?? 'einem früheren Mitglied'} am{' '}
        {formatBerlinDateTime(line.recordedAt)}.
      </span>
    </li>
  );
}

/** The form's footer: what a switch changes, and the save with its pending state. */
function StandbyRuleFooter({ isPending }: { isPending: boolean }) {
  return (
    <CardFooter className="flex flex-col items-start gap-3 border-t sm:flex-row sm:items-center sm:justify-between">
      <p className="text-sm text-muted-foreground">
        Die Regel gilt für jeden Tag ab dem Datum. Abgeschlossene Monate und erfasste Minuten bleiben, wie sie
        sind.
      </p>
      <span className="flex items-center gap-2">
        <InlinePending active={isPending} label="Bereitschaftsregel wird gespeichert" />
        <Button type="submit" disabled={isPending}>
          {isPending ? 'Speichert…' : 'Regel speichern'}
        </Button>
      </span>
    </CardFooter>
  );
}

function StandbyRuleForm({
  settings,
  organizationId,
}: {
  settings: StandbyRuleSettings;
  organizationId: string;
}) {
  const { showBanner } = useBanner();
  const { run, isPending } = useServerAction(saveStandbyRule);
  const [countsAsWorkingTime, setCountsAsWorkingTime] = useState(!settings.countsToday);
  const [effectiveFrom, setEffectiveFrom] = useSuggestedDate(settings.today);
  const [dateError, setDateError] = useState<string | undefined>();

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isPending) return;
    const missingDate = effectiveFrom ? undefined : 'Bitte wähle, ab wann die Regel gilt.';
    setDateError(missingDate);
    if (focusFirstInvalidField({ [DATE_FIELD_ID]: missingDate }) || !effectiveFrom) return;
    try {
      const result = await run({
        organizationId,
        countsAsWorkingTime,
        effectiveFrom: toLocalDateString(effectiveFrom),
        expectedRuleCount: settings.ruleCount,
      });
      if (!result.success) {
        showBanner({
          message: describeFailure(result.error, ERROR_MESSAGES, ERROR_MESSAGES.update_failed),
          variant: 'error',
        });
        return;
      }
      // The action's response renders the route with the new switch in the history.
      showBanner({
        message: `Ab ${formatGermanDate(toLocalDateString(effectiveFrom))}: Bereitschaft ohne Einsatz ${
          countsAsWorkingTime ? 'zählt' : 'zählt nicht'
        } als Arbeitszeit.`,
        variant: 'success',
      });
    } catch {
      showBanner({ message: ERROR_MESSAGES.update_failed, variant: 'error' });
    }
  };

  return (
    <form onSubmit={handleSubmit} aria-label="Bereitschaftsregel ändern" noValidate>
      <CardContent className="grid gap-4 sm:grid-cols-2">
        <Field label="Bereitschaft ohne Einsatz" htmlFor="standby-rule-choice" required>
          <Select
            value={countsAsWorkingTime ? 'counts' : 'doesNotCount'}
            onValueChange={(value) => setCountsAsWorkingTime(value === 'counts')}
          >
            <SelectTrigger id="standby-rule-choice">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="doesNotCount">{RULE_LABELS.doesNotCount}</SelectItem>
              <SelectItem value="counts">{RULE_LABELS.counts}</SelectItem>
            </SelectContent>
          </Select>
        </Field>
        <Field label="Gilt ab" htmlFor={DATE_FIELD_ID} required error={dateError}>
          <DatePicker
            id={DATE_FIELD_ID}
            ariaLabel="Gilt ab"
            value={effectiveFrom}
            onChange={(date) => {
              setEffectiveFrom(date);
              if (date) setDateError(undefined);
            }}
          />
        </Field>
      </CardContent>
      <StandbyRuleFooter isPending={isPending} />
    </form>
  );
}

/**
 * Whether standby without a call-out counts as working time
 * (docs/features/time-tracking.md, „Standby rule“): the rule in force today,
 * every switch with who made it and the value before, and for the Admin the
 * form for the next switch. Büro reads it.
 */
export function StandbyRuleCard({
  settings,
  organizationId,
  canEdit,
}: {
  settings: StandbyRuleSettings;
  /** The organization the page was rendered for; the save names it. */
  organizationId: string;
  canEdit: boolean;
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Bereitschaft ohne Einsatz</CardTitle>
        <CardDescription>
          Rufbereitschaft, also Bereitschaft von zu Hause oder ohne festen Ort: Zählt sie als Arbeitszeit,
          auch wenn kein Einsatz kommt? Das gilt für Tag, Woche und Überstunden
          {settings.zeitkontoFollowsRule ? ' und für das Zeitkonto' : ''}. Bereitschaft vor Ort und jeder
          Notdienst-Einsatz zählen immer.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-2 text-sm">
        <p>
          Heute: <span className="font-medium">{ruleLabel(settings.countsToday)}</span>
        </p>
        {settings.zeitkontoFollowsRule ? null : (
          <p className="text-muted-foreground">
            Bis zum Startdatum der ersten Umstellung gelten für Bereitschaft im Zeitkonto eure bisherigen
            Gutschriftregeln.
          </p>
        )}
        {settings.lines.length > 0 ? (
          <ul aria-label="Verlauf der Bereitschaftsregel" className="divide-y">
            {settings.lines.map((line) => (
              <HistoryLine key={line.id} line={line} />
            ))}
          </ul>
        ) : (
          <p className="text-muted-foreground">Seit Beginn: {RULE_LABELS.doesNotCount}.</p>
        )}
      </CardContent>
      {canEdit ? (
        <StandbyRuleForm settings={settings} organizationId={organizationId} />
      ) : (
        <CardFooter className="border-t">
          <p className="text-sm text-muted-foreground">
            Du kannst die Regel einsehen, aber nur der Admin kann sie ändern.
          </p>
        </CardFooter>
      )}
    </Card>
  );
}
