import type { Ref } from 'react';
import { StyleSheet, View } from 'react-native';
import { CheckRow, ChoiceField } from '@/components/ui/choice-field';
import type { FieldHandle } from '@/components/ui/form-scroll';
import { TextField } from '@/components/ui/text-field';
import { Text } from '@/components/ui/text';
import { CHOOSE, TIME } from '@/report-messages';
import type { ReportField, ReportTexts } from '@/reports/report-fields';
import { chosen } from '@/reports/report-form';
import { typedDay } from '@/reports/typed-moment';

const KINDS = { line: 'line', text: 'lines', minutes: 'number', day: 'day', moment: 'day' } as const;

/** One field of the report as reports/report-fields.ts describes it. A moment has a day and a time beside it. */
export function ReportFieldInput({
  field,
  texts,
  required,
  error,
  marked,
  change,
  editable,
}: {
  editable: boolean;
  field: ReportField;
  texts: ReportTexts;
  required: boolean;
  error: string | undefined;
  marked: Ref<FieldHandle>;
  change: (key: string, value: string) => void;
}) {
  const { key, label, type } = field;
  if (type === 'check')
    return (
      <CheckRow
        label={label}
        checked={texts[key] === 'true'}
        onChange={(checked) => change(key, checked ? 'true' : '')}
      />
    );
  if (type === 'choice')
    return (
      <ChoiceField
        ref={error ? marked : null}
        label={label}
        hint={field.hint}
        options={Object.entries(field.options)}
        value={chosen(field, texts)}
        placeholder={CHOOSE}
        optional={!required}
        error={error}
        onChange={(value) => change(key, value)}
      />
    );
  const focusTime = error && type === 'moment' && typedDay(texts[key] ?? '') !== null;
  const input = (
    <TextField
      editable={editable}
      ref={error && !focusTime ? marked : null}
      label={label}
      kind={KINDS[type]}
      initial={texts[key]}
      optional={!required}
      {...((type === 'line' || type === 'text') && { maxLength: field.max })}
      // Under both inputs of a moment, not only the first.
      error={type === 'moment' ? undefined : error}
      onChange={(value) => change(key, value)}
    />
  );
  if (type !== 'moment') return input;
  return (
    <View style={styles.moment}>
      <View style={styles.pair}>
        <View style={styles.day}>{input}</View>
        <View style={styles.time}>
          <TextField
            editable={editable}
            ref={error && focusTime ? marked : null}
            label={TIME}
            kind="time"
            initial={texts[`${key}.time`]}
            optional={!required}
            onChange={(value) => change(`${key}.time`, value)}
          />
        </View>
      </View>
      {error && <Text tone="danger">{error}</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  moment: { gap: 8 },
  pair: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  day: { flexGrow: 3, flexBasis: 160 },
  time: { flexGrow: 1, flexBasis: 100 },
});
