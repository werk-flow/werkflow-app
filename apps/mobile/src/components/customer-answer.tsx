import { customerDecisionFieldsSchema } from '@werkflow/contracts/customer-decision';
import {
  CUSTOMER_DECISION_TYPES,
  customerDecisionNeedsReason,
} from '@werkflow/contracts/customer-decision-types';
import { isStorableText } from '@werkflow/contracts/storable-text';
import { CUSTOMER_DECISION_LABELS } from '@werkflow/copy/work-artifacts';
import { useRef, useState } from 'react';
import { AccessibilityInfo, Keyboard } from 'react-native';
import { Button } from '@/components/ui/button';
import { ChoiceField } from '@/components/ui/choice-field';
import { DictationForm } from '@/components/ui/dictation-row';
import { useMarkedFields } from '@/components/ui/marked-fields';
import { Text } from '@/components/ui/text';
import { TextField } from '@/components/ui/text-field';
import type { Review } from '@/customer-decisions/decisions';
import { storableDecision, type CustomerAnswer } from '@/customer-decisions/rules';
import {
  CHOICE,
  CONTACT,
  INVALID,
  NAME,
  PICK,
  REASON,
  RELATION,
  ROLE,
  SIGN,
  WITHOUT,
} from '@/decision-messages';

const options = CUSTOMER_DECISION_TYPES.map((type) => [type, CUSTOMER_DECISION_LABELS[type]] as const);
const { signer, reason } = customerDecisionFieldsSchema.shape;
const limits = { ...signer.shape, role: signer.shape.role.unwrap(), reason: reason.unwrap() };

export function CustomerAnswerForm({
  preview,
  changed,
  proceed,
}: {
  preview: Review;
  changed: () => void;
  proceed: (answer: CustomerAnswer, draw: boolean) => void;
}) {
  const { marked, requestFocus } = useMarkedFields();
  const [values, setValues] = useState({
    name: '',
    role: '',
    relationship: CONTACT,
    decision: '',
    reason: '',
  });
  const latest = useRef(values);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const change = (key: keyof typeof values, value: string) => {
    changed();
    latest.current = { ...latest.current, [key]: value };
    setValues(latest.current);
    setErrors((old) => ({ ...old, [key]: '', ...(key === 'decision' && { reason: '' }) }));
  };
  const submit = (draw: boolean) => {
    const { name, role, relationship, decision, reason } = latest.current;
    const { artifactId, revisionId } = preview.draft;
    const type = CUSTOMER_DECISION_TYPES.find((candidate) => candidate === decision);
    const parsed = storableDecision.safeParse({
      artifactId,
      revisionId,
      recorderId: preview.recorderId,
      decision,
      signer: { name, relationship, ...(role.trim() && { role }) },
      ...(type && customerDecisionNeedsReason(type) && { reason }),
    });
    if (!parsed.success) {
      const problems: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        if (!issue.path.length) continue;
        const key = String(issue.path.at(-1));
        if (key === 'name' && name.trim() && issue.code === 'too_small') {
          problems.name = INVALID.shortName;
          continue;
        }
        problems[key] =
          key === 'name' || key === 'relationship' || key === 'reason' || key === 'decision'
            ? INVALID[key]
            : INVALID.field;
      }
      for (const [key, value] of Object.entries(latest.current))
        if (!isStorableText(value)) problems[key] = INVALID.field;
      requestFocus();
      setErrors(problems);
      AccessibilityInfo.announceForAccessibility(Object.values(problems).join(' '));
      return;
    }
    Keyboard.dismiss();
    proceed(parsed.data, draw);
  };
  const field = (key: keyof typeof limits, label: string) => {
    const maxLength = limits[key].maxLength;
    return (
      <TextField
        kind={key === 'reason' ? 'lines' : 'line'}
        label={label}
        initial={values[key]}
        optional={key === 'role'}
        {...(maxLength && { maxLength })}
        ref={errors[key] ? marked : null}
        error={errors[key]}
        onChange={(value) => change(key, value)}
      />
    );
  };
  const type = CUSTOMER_DECISION_TYPES.find((candidate) => candidate === values.decision);
  return (
    <DictationForm>
      <Text>{preview.wording}</Text>
      {field('name', NAME)}
      {field('role', ROLE)}
      {field('relationship', RELATION)}
      <ChoiceField
        ref={errors.decision ? marked : null}
        label={CHOICE}
        value={values.decision}
        options={options}
        placeholder={PICK}
        error={errors.decision}
        onChange={(value) => change('decision', value)}
      />
      {type && customerDecisionNeedsReason(type) && field('reason', REASON)}
      {Object.values(errors).some(Boolean) && <Text tone="danger">{INVALID.form}</Text>}
      <Button label={SIGN} onPress={() => submit(true)} />
      <Button label={WITHOUT} variant="outline" onPress={() => submit(false)} />
    </DictationForm>
  );
}
