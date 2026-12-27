'use client';

import { useLayoutEffect, useRef, useState, type FormEvent } from 'react';

import { SettingsFormActions } from '@/components/settings/settings-form-actions';
import {
  DatedChangeFields,
  DatedHistory,
  HistoryEntry,
  STANDBY_RULE_FIELDS,
  STANDBY_RULE_NOTE,
  STANDBY_RULE_SUBMIT,
  standbyRuleHeading,
  TimeGroupCard,
} from '@/components/settings/time-settings-parts';
import { FormGroupBody, type FormGroupProps } from '@/components/shared/form-body';
import { FormPair } from '@/components/shared/form-layout';
import { useBanner } from '@/components/ui/banner';
import { DatePicker } from '@/components/ui/date-picker';
import { Field } from '@/components/ui/field';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useSuggestedDate } from '@/components/zeiterfassung/time-account-date-field';
import { useServerAction } from '@/hooks/use-server-action';
import { describeFailure } from '@werkflow/copy/action-messages';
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
  history_full: 'Der Verlauf ist voll: Er fasst höchstens 500 Einträge. Der Support hilft dir gern weiter.',
  update_failed: 'Die Bereitschaftsregel konnte nicht gespeichert werden.',
} satisfies Record<string, string>;

const DATE_FIELD_ID = 'standby-rule-effective-from';
/** The refusals another date answers. */
const DATE_REFUSALS: readonly string[] = ['invalid_date', 'date_too_early', 'period_closed'];

function ruleLabel(countsAsWorkingTime: boolean): string {
  return countsAsWorkingTime ? RULE_LABELS.counts : RULE_LABELS.doesNotCount;
}

function RuleHistoryEntry({ line }: { line: StandbyRuleHistoryLine }) {
  if (line.carriedOver)
    return (
      <HistoryEntry
        change={`Seit Beginn: ${ruleLabel(line.countsAsWorkingTime)}`}
        record="Aus der bisherigen Zeiterfassung übernommen."
      />
    );
  const before =
    line.previousCountsAsWorkingTime === null
      ? ''
      : `Vorher: ${ruleLabel(line.previousCountsAsWorkingTime)}. `;
  return (
    <HistoryEntry
      change={`Ab ${formatGermanDate(line.effectiveFrom)}: ${ruleLabel(line.countsAsWorkingTime)}`}
      record={`${before}Geändert von ${line.recordedByName ?? 'einem früheren Mitglied'} am ${formatBerlinDateTime(line.recordedAt)}.`}
    />
  );
}

function RuleChange({
  countsAsWorkingTime,
  onRuleChange,
  effectiveFrom,
  onDateChange,
  dateError,
}: {
  countsAsWorkingTime: boolean;
  onRuleChange: (countsAsWorkingTime: boolean) => void;
  effectiveFrom: Date | undefined;
  onDateChange: (date: Date | undefined) => void;
  dateError: string | undefined;
}) {
  return (
    <FormPair>
      <Field density="form" {...STANDBY_RULE_FIELDS.choice} htmlFor="standby-rule-choice">
        <Select
          value={countsAsWorkingTime ? 'counts' : 'doesNotCount'}
          onValueChange={(value) => onRuleChange(value === 'counts')}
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
      <Field density="form" {...STANDBY_RULE_FIELDS.date} htmlFor={DATE_FIELD_ID} error={dateError}>
        <DatePicker id={DATE_FIELD_ID} ariaLabel="Gilt ab" value={effectiveFrom} onChange={onDateChange} />
      </Field>
    </FormPair>
  );
}

/** Both standby forms stay editable during a save. Only mark the day the server actually refused. */
export function useStandbyDate(suggestion: string, fieldId: string, setFailure: (message: string) => void) {
  const [effectiveFrom, setEffectiveFrom] = useSuggestedDate(suggestion);
  const day = effectiveFrom && toLocalDateString(effectiveFrom);
  const currentDay = useRef(day);
  useLayoutEffect(() => {
    currentDay.current = day;
    return () => {
      currentDay.current = undefined;
    };
  }, [day]);

  const refuseDate = (message: string, mark: (message: string) => void) => {
    if (!day) return;
    if (day !== currentDay.current) {
      setFailure(`${formatGermanDate(day)}: ${message}`);
      return;
    }
    mark(message);
    focusFirstInvalidField({ [fieldId]: message });
  };
  return { effectiveFrom, setEffectiveFrom, refuseDate };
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
  const [failure, setFailure] = useState<string | null>(null);
  const { effectiveFrom, setEffectiveFrom, refuseDate } = useStandbyDate(
    settings.today,
    DATE_FIELD_ID,
    setFailure,
  );
  const [dateError, setDateError] = useState<string | undefined>();

  const refuse = (error: string) => {
    const message = describeFailure(error, ERROR_MESSAGES, ERROR_MESSAGES.update_failed);
    if (!DATE_REFUSALS.includes(error)) return setFailure(message);
    refuseDate(message, setDateError);
  };
  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isPending) return;
    const missingDate = effectiveFrom ? undefined : 'Bitte wähle, ab wann die Regel gilt.';
    setDateError(missingDate);
    if (focusFirstInvalidField({ [DATE_FIELD_ID]: missingDate }) || !effectiveFrom) return;
    setFailure(null);
    try {
      const result = await run({
        organizationId,
        countsAsWorkingTime,
        effectiveFrom: toLocalDateString(effectiveFrom),
        expectedRuleCount: settings.ruleCount,
      });
      if (!result.success) return refuse(result.error);
      // The action's response renders the route with the new switch in the history.
      showBanner({
        message: `Ab ${formatGermanDate(toLocalDateString(effectiveFrom))}: Bereitschaft ohne Einsatz ${
          countsAsWorkingTime ? 'zählt' : 'zählt nicht'
        } als Arbeitszeit.`,
        variant: 'success',
      });
    } catch {
      setFailure(ERROR_MESSAGES.update_failed);
    }
  };

  return (
    <form onSubmit={handleSubmit} aria-label="Bereitschaftsregel ändern" noValidate>
      <DatedChangeFields note={STANDBY_RULE_NOTE}>
        <RuleChange
          countsAsWorkingTime={countsAsWorkingTime}
          onRuleChange={setCountsAsWorkingTime}
          effectiveFrom={effectiveFrom}
          onDateChange={(date) => {
            setEffectiveFrom(date);
            if (date) setDateError(undefined);
          }}
          dateError={dateError}
        />
      </DatedChangeFields>
      <SettingsFormActions
        {...STANDBY_RULE_SUBMIT}
        pending={isPending}
        pendingLabel="Speichert…"
        failure={failure}
      />
    </form>
  );
}

type StandbyRuleProps = {
  settings: StandbyRuleSettings;
  /** The organization the page was rendered for; the save names it. */
  organizationId: string;
  canEdit: boolean;
};

/**
 * Whether standby without a call-out counts as working time
 * (docs/features/time-tracking.md, „Standby rule“): the rule in force today,
 * every switch with who made it and the value before, and for the Admin the
 * form for the next switch. Büro reads it.
 */
function standbyRuleGroup({ settings, organizationId, canEdit }: StandbyRuleProps): FormGroupProps {
  const { countsToday, zeitkontoFollowsRule, lines } = settings;
  const content = (
    <>
      <DatedHistory
        today={ruleLabel(countsToday)}
        note={
          zeitkontoFollowsRule
            ? undefined
            : 'Bis zum Startdatum der ersten Umstellung gelten für Bereitschaft im Zeitkonto eure bisherigen Gutschriftregeln.'
        }
        label="Verlauf der Bereitschaftsregel"
        start={`Seit Beginn: ${RULE_LABELS.doesNotCount}.`}
      >
        {lines.length > 0 && lines.map((line) => <RuleHistoryEntry key={line.id} line={line} />)}
      </DatedHistory>
      {canEdit && <StandbyRuleForm settings={settings} organizationId={organizationId} />}
    </>
  );
  return {
    ...standbyRuleHeading({ zeitkonto: zeitkontoFollowsRule, canEdit }),
    state: { kind: 'read', content },
  };
}

export function StandbyRuleCard(props: StandbyRuleProps) {
  return (
    <TimeGroupCard>
      <FormGroupBody {...standbyRuleGroup(props)} primary={false} />
    </TimeGroupCard>
  );
}
