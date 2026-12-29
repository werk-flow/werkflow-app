import { WORK_ARTIFACT_MEASUREMENT_UNITS } from '@werkflow/contracts/work-artifact-types';
import { WORK_ARTIFACT_UNIT_LABELS } from '@werkflow/copy/work-artifacts';
import { randomUUID } from 'expo-crypto';
import type { Ref } from 'react';
import type { FieldHandle } from '@/components/ui/form-scroll';
import { StyleSheet, View } from 'react-native';
import { Button } from '@/components/ui/button';
import { ChoiceField } from '@/components/ui/choice-field';
import { Heading, Text } from '@/components/ui/text';
import { TextField } from '@/components/ui/text-field';
import {
  ADD_LINE,
  CHOOSE,
  LINE_DESCRIPTION,
  LINE_LOCATION,
  LINE_QUANTITY,
  LINE_UNIT,
  LINE_UNIT_SPOKEN,
  LINES,
  REMOVE_LINE,
} from '@/report-messages';
import type { ReportLine, ReportProblems } from '@/reports/report-form';

const UNITS = WORK_ARTIFACT_MEASUREMENT_UNITS.map((unit) => [unit, WORK_ARTIFACT_UNIT_LABELS[unit]] as const);

/** The positions of an Aufmaß. */
export function ReportLines({
  lines,
  marked,
  problems,
  change,
  editable,
}: {
  editable: boolean;
  marked: Ref<FieldHandle>;
  lines: readonly ReportLine[];
  problems: ReportProblems;
  change: (update: (current: ReportLine[]) => ReportLine[]) => void;
}) {
  const patch = (id: string, part: Partial<ReportLine>) =>
    change((current) => current.map((line) => (line.id === id ? { ...line, ...part } : line)));
  return (
    <View style={styles.lines}>
      <Heading size="section">{LINES}</Heading>
      {problems.measurementLines && <Text tone="danger">{problems.measurementLines}</Text>}
      {lines.map(({ id, description, quantity, unit, location }, index) => (
        <View key={id} className="rounded-md border border-border" style={styles.line}>
          <TextField
            editable={editable}
            label={LINE_DESCRIPTION}
            kind="line"
            maxLength={500}
            initial={description}
            ref={problems[`measurementLineDescription.${index}`] ? marked : null}
            error={problems[`measurementLineDescription.${index}`]}
            onChange={(value) => patch(id, { description: value })}
          />
          <TextField
            editable={editable}
            label={LINE_QUANTITY}
            kind="number"
            initial={quantity}
            ref={problems[`measurementLineQuantity.${index}`] ? marked : null}
            error={problems[`measurementLineQuantity.${index}`]}
            onChange={(value) => patch(id, { quantity: value })}
          />
          <ChoiceField
            label={LINE_UNIT}
            spoken={LINE_UNIT_SPOKEN}
            options={UNITS}
            value={unit}
            placeholder={CHOOSE}
            optional
            onChange={(value) => {
              const next = WORK_ARTIFACT_MEASUREMENT_UNITS.find((candidate) => candidate === value);
              if (next) patch(id, { unit: next });
            }}
          />
          <TextField
            editable={editable}
            label={LINE_LOCATION}
            kind="line"
            maxLength={500}
            optional
            initial={location}
            ref={problems[`measurementLineLocation.${index}`] ? marked : null}
            error={problems[`measurementLineLocation.${index}`]}
            onChange={(value) => patch(id, { location: value })}
          />
          <View style={styles.start}>
            <Button
              variant="danger"
              label={REMOVE_LINE}
              onPress={() => change((current) => current.filter((line) => line.id !== id))}
            />
          </View>
        </View>
      ))}
      <View style={styles.start}>
        <Button
          variant="outline"
          label={ADD_LINE}
          onPress={() =>
            change((current) => [
              ...current,
              { id: randomUUID(), description: '', location: '', quantity: '1', unit: 'piece' },
            ])
          }
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  lines: { gap: 12 },
  line: { gap: 12, padding: 12 },
  start: { alignItems: 'flex-start' },
});
