import { WORK_ARTIFACT_KIND_LABELS, WORK_ARTIFACT_UNIT_LABELS } from '@werkflow/copy/work-artifacts';
import { View } from 'react-native';
import { Heading, Text } from '@/components/ui/text';
import type { CustomerPreview } from '@/customer-decisions/decisions';
import { VERSION } from '@/decision-messages';
import { ReportAttachment } from '@/components/report-photos';
import { LINES, PHOTOS } from '@/report-messages';
import { COMMON_FIELDS, CUSTOMER_FIELDS, KIND_FIELDS, type ReportField } from '@/reports/report-fields';
import { shownMoment } from '@/reports/typed-moment';

type Draft = CustomerPreview['draft'];

function fact(field: ReportField, draft: Draft) {
  const { key } = field;
  if (key === 'title') return null;
  const value = key === 'capturedAt' ? draft.capturedAt : draft.content[key];
  if (!value) return null;
  if (field.type === 'check') return <Text key={key}>{field.label}</Text>;
  if (typeof value !== 'string') return null;
  const formatted = () => {
    if (field.type === 'choice') return field.options[value];
    if (field.type === 'day') return value.split('-').toReversed().join('.');
    if (field.type === 'moment') {
      const { day, time } = shownMoment(value);
      return [day, time].join(' · ');
    }
    return value;
  };
  return (
    <View key={key}>
      <Text size="hint" tone="quiet">
        {field.label}
      </Text>
      <Text>{formatted()}</Text>
    </View>
  );
}

/** Only fields of the displayed kind. Drafts can retain hidden text from a previous kind. */
export function CustomerReport({ draft }: { draft: Draft }) {
  const { kind, content, photos } = draft;
  return (
    <>
      <Heading size="page">{draft.title}</Heading>
      <Text weight="medium">
        {WORK_ARTIFACT_KIND_LABELS[kind]} · {VERSION}
      </Text>
      {[...COMMON_FIELDS, ...KIND_FIELDS[kind], ...CUSTOMER_FIELDS].map((field) => fact(field, draft))}
      {kind === 'measurement' && content.measurementLines?.length ? (
        <>
          <Heading size="section">{LINES}</Heading>
          {content.measurementLines.map(({ id, description, location, quantity, unit, note }, index) => (
            <View key={id ?? index}>
              <Text weight="medium">{description}</Text>
              {location && <Text>{location}</Text>}
              <Text>
                {quantity} {WORK_ARTIFACT_UNIT_LABELS[unit]}
              </Text>
              {note && <Text>{note}</Text>}
            </View>
          ))}
        </>
      ) : null}
      {photos.length > 0 && <Heading size="section">{PHOTOS}</Heading>}
      {photos.map(({ documentId, linkId }, index) => (
        <ReportAttachment key={linkId} id={documentId} position={index + 1} />
      ))}
    </>
  );
}
