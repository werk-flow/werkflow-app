import { useState, type Ref } from 'react';
import { Pressable, StyleSheet, View, type ViewInstance } from 'react-native';
import { CheckMark } from '@/components/ui/check-mark';
import { useFieldFocus, type FieldHandle } from '@/components/ui/form-scroll';
import { Icon } from '@/components/ui/icon';
import { ChoiceRow } from '@/components/ui/list-row';
import { Text } from '@/components/ui/text';

/** A labelled field with one of a few choices. A tap opens them under it, and a choice closes them again. */
export function ChoiceField({
  ref,
  label,
  spoken = label,
  hint,
  options,
  value,
  placeholder,
  optional = false,
  error,
  onChange,
}: {
  ref?: Ref<FieldHandle>;
  label: string;
  /** What a screen reader says where the label alone is too short. */
  spoken?: string;
  hint?: string | undefined;
  options: readonly (readonly [value: string, label: string])[];
  value: string;
  /** Stands in the field while nothing is chosen. */
  placeholder: string;
  optional?: boolean;
  error?: string | undefined;
  onChange: (value: string) => void;
}) {
  const { field, control } = useFieldFocus<ViewInstance>(ref, 'choice');
  const [open, setOpen] = useState(false);
  const chosen = options.find(([candidate]) => candidate === value)?.[1];
  return (
    <View ref={field} collapsable={false} style={styles.field}>
      {/* A screen reader reads the label with the field, so it skips the one above it. */}
      <View aria-hidden>
        <Text weight="medium">
          {label}
          {!optional && <Text tone="quiet"> *</Text>}
        </Text>
      </View>
      <Pressable
        ref={control}
        accessibilityRole="button"
        accessibilityLabel={`${optional ? spoken : `${spoken}, Pflichtfeld`}: ${chosen ?? placeholder}`}
        accessibilityHint={error ?? hint}
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen(!open)}
        className={`rounded-md border bg-background active:bg-muted ${error ? 'border-destructive' : 'border-input'}`}
        style={styles.box}
      >
        <View style={styles.chosen}>
          <Text tone={chosen ? 'default' : 'quiet'}>{chosen ?? placeholder}</Text>
        </View>
        <Icon symbol="chevron-down" size={16} role="muted-foreground" />
      </Pressable>
      {open && (
        <View className="rounded-md border border-border">
          {options.map(([candidate, name]) => (
            <ChoiceRow
              key={candidate}
              label={name}
              selected={candidate === value}
              busy={false}
              onPress={() => {
                setOpen(false);
                onChange(candidate);
              }}
            />
          ))}
        </View>
      )}
      {error ? (
        <Text tone="danger">{error}</Text>
      ) : (
        hint && (
          <Text size="hint" tone="quiet">
            {hint}
          </Text>
        )
      )}
    </View>
  );
}

/** One thing that is so or not. The whole line takes the tap. */
export function CheckRow({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityLabel={label}
      accessibilityState={{ checked }}
      onPress={() => onChange(!checked)}
      className="rounded-md active:bg-muted"
      style={styles.check}
    >
      <CheckMark checked={checked} />
      <View style={styles.chosen}>
        <Text>{label}</Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  field: { gap: 8 },
  box: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  chosen: { flex: 1 },
  check: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 12 },
});
