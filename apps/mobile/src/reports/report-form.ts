import { isStorableText } from '@werkflow/contracts/storable-text';
import {
  saveWorkArtifactFields,
  workArtifactDraftSchema,
  type WorkArtifactDraftInput,
} from '@werkflow/contracts/work-artifact-draft';
import { workArtifactFieldIssues } from '@werkflow/contracts/work-artifact-field-rules';
import {
  WORK_ARTIFACT_KINDS,
  WORK_ARTIFACT_MEASUREMENT_UNITS,
  type WorkArtifactKind,
} from '@werkflow/contracts/work-artifact-types';
import { z } from '@werkflow/contracts/zod';
import { MEASUREMENT_LINE_MESSAGES, workArtifactRuleMessage } from '@werkflow/copy/work-artifacts';
import { DAY_INVALID, FIELD_INVALID, MINUTES_INVALID, MOMENT_INVALID, TEXT_INVALID } from '@/report-messages';
import {
  COMMON_FIELDS,
  CUSTOMER_FIELDS,
  KIND_FIELDS,
  type ReportField,
  type ReportTexts,
} from '@/reports/report-fields';
import { shownMoment, typedDay, typedInstant } from '@/reports/typed-moment';

const lineSchema = z.strictObject({
  id: z.string(),
  description: z.string(),
  location: z.string(),
  quantity: z.string(),
  unit: z.enum(WORK_ARTIFACT_MEASUREMENT_UNITS),
});
const textKeys = new Set([
  'instructionItemId',
  ...[...COMMON_FIELDS, ...CUSTOMER_FIELDS, ...Object.values(KIND_FIELDS).flat()].flatMap(({ key, type }) =>
    type === 'moment' ? [key, `${key}.time`] : [key],
  ),
]);
/** What the form holds and the phone stores: each text as it was typed, also one that is no date yet. */
export const reportFormSchema = z.strictObject({
  version: z.literal(1).optional(),
  revisionId: z.string(),
  /** The job's number and title (`jobLine`), also once it is none of today's. The server gets none of it. */
  jobLabel: z.string(),
  kind: z.enum(WORK_ARTIFACT_KINDS),
  visibility: z.enum(['internal_only', 'customer_facing']),
  texts: z.record(
    z.string().refine((key) => textKeys.has(key)),
    z.string(),
  ),
  lines: z.array(lineSchema),
  /** The camera or the library is open for it. Android may end the app meanwhile and keeps the picture. */
  picking: z.boolean().optional(),
});
export type ReportForm = z.infer<typeof reportFormSchema>;
export type ReportLine = ReportForm['lines'][number];

/** Prefill today's recorded visit, if available. */
export function newReportForm(
  revisionId: string,
  jobLabel: string,
  now: Date,
  startedAt: string | null,
  endedAt: string | null = null,
): ReportForm {
  const moment = (key: string, instant: Date | string) => {
    const { day, time } = shownMoment(instant);
    return { [key]: day, [`${key}.time`]: time };
  };
  const today = shownMoment(now).day;
  return {
    version: 1,
    revisionId,
    jobLabel,
    kind: 'work_report',
    visibility: 'internal_only',
    texts: {
      ...moment('capturedAt', now),
      ...(startedAt ? moment('visitStartedAt', startedAt) : {}),
      ...(endedAt ? moment('visitEndedAt', endedAt) : {}),
      workDate: today,
      measurementDate: today,
    },
    lines: [],
  };
}

const isThere = ({ when }: ReportField, texts: ReportTexts): boolean => !when || when(texts);

/** The fields the form shows now, in their order. */
export const shownFields = ({
  kind,
  visibility,
  texts,
}: Pick<ReportForm, 'kind' | 'visibility' | 'texts'>): {
  kind: readonly ReportField[];
  customer: readonly ReportField[];
} => ({
  kind: KIND_FIELDS[kind].filter((field) => isThere(field, texts)),
  customer: visibility === 'customer_facing' ? CUSTOMER_FIELDS : [],
});

/** What stands in a choice: the person's own, else the one the form opens with. */
export const chosen = (field: Extract<ReportField, { type: 'choice' }>, texts: ReportTexts): string =>
  texts[field.key] ?? field.initial;

/** A field's value for the server, undefined when it is empty, or what is wrong with it. */
function valueOf(field: ReportField, texts: ReportTexts): { value?: unknown; problem?: string } {
  const typed = (texts[field.key] ?? '').trim();
  switch (field.type) {
    case 'check':
      return typed === 'true' ? { value: true } : {};
    case 'choice':
      return chosen(field, texts) ? { value: chosen(field, texts) } : {};
    case 'moment': {
      const time = (texts[`${field.key}.time`] ?? '').trim();
      if (!typed && !time) return {};
      const value = typedInstant(typed, time);
      return value ? { value } : { problem: MOMENT_INVALID };
    }
    case 'day': {
      const value = typedDay(typed);
      return !typed ? {} : value ? { value } : { problem: DAY_INVALID };
    }
    case 'minutes':
      return !typed
        ? {}
        : saveWorkArtifactFields.shape.content.shape.actualLaborMinutes.safeParse(typed).success
          ? { value: typed }
          : { problem: MINUTES_INVALID };
    case 'line':
    case 'text':
      if (!isStorableText(typed)) return { problem: TEXT_INVALID };
      return typed ? { value: typed } : {};
  }
}

/** The fields whose content goes along: the shown ones and, as on the web, the texts typed under another kind. */
function sentFields(form: ReportForm): readonly ReportField[] {
  const shown = shownFields(form);
  const hidden = WORK_ARTIFACT_KINDS.filter((kind: WorkArtifactKind) => kind !== form.kind)
    .flatMap((kind) => KIND_FIELDS[kind])
    .filter(({ type, when }) => !when && (type === 'line' || type === 'text'));
  return [...shown.kind, ...shown.customer, ...hidden];
}

const { title, kind, visibility, capturedAt, content } = saveWorkArtifactFields.shape;
const savedSchema = z.object({ title, kind, visibility, capturedAt, content });

/** What is wrong with a form, by the key of its field; a position's by `<field>.<index>`. */
export type ReportProblems = Readonly<Record<string, string>>;
type CheckedForm =
  | { saved: z.infer<typeof savedSchema>; problems: null }
  | { saved: null; problems: ReportProblems };

/** The content a form stands for, under the rules of a saved draft, which the server applies again. */
export function checkedForm(form: ReportForm, savedAt?: string): CheckedForm {
  const { instructionItemId } = form.texts;
  const problems: Record<string, string> = {};
  const values: Record<string, unknown> = {};
  for (const field of [...COMMON_FIELDS, ...sentFields(form)]) {
    const { value, problem } = valueOf(field, form.texts);
    if (problem) problems[field.key] = problem;
    else if (value !== undefined) values[field.key] = value;
  }
  if (form.kind === 'measurement')
    form.lines.forEach(({ description, location }, index) => {
      if (!isStorableText(description)) problems[`measurementLineDescription.${index}`] = TEXT_INVALID;
      if (!isStorableText(location)) problems[`measurementLineLocation.${index}`] = TEXT_INVALID;
    });
  // Like savedContent on the web, keep a complete next visit after a kind switch.
  if (form.kind !== 'work_report') {
    const next = typedInstant(form.texts.nextVisitAt ?? '', form.texts['nextVisitAt.time'] ?? '');
    if (next) values.nextVisitAt = next;
  }
  const { title: titled = '', capturedAt: captured, ...contents } = values;
  // As on the web, an empty „Erfasst am“ is this moment.
  const parsed = savedSchema.safeParse({
    title: titled,
    kind: form.kind,
    visibility: form.visibility,
    capturedAt: captured ?? savedAt ?? new Date().toISOString(),
    content: {
      ...contents,
      ...(instructionItemId ? { instructionItemId } : {}),
      ...(form.kind === 'measurement' && form.lines.length
        ? {
            measurementLines: form.lines.map(({ location, ...line }) => ({
              ...line,
              ...(location.trim() ? { location } : {}),
            })),
          }
        : {}),
    },
  });
  if (!parsed.success)
    for (const { path } of parsed.error.issues) {
      const [, field, index, part] = path;
      if (
        field === 'measurementLines' &&
        typeof index === 'number' &&
        (part === 'description' || part === 'location' || part === 'quantity')
      ) {
        const name = part === 'description' ? 'Description' : part === 'location' ? 'Location' : 'Quantity';
        problems[`measurementLine${name}.${index}`] ??= FIELD_INVALID;
      } else problems[String(field ?? path[0])] ??= FIELD_INVALID;
    }
  else
    for (const issue of workArtifactFieldIssues({ ...parsed.data, submit: false }))
      if (issue.field === 'measurementLineDescription' || issue.field === 'measurementLineQuantity')
        problems[`${issue.field}.${issue.line}`] = MEASUREMENT_LINE_MESSAGES[issue.field];
      else problems[issue.field] ??= workArtifactRuleMessage(issue);
  return parsed.success && Object.keys(problems).length === 0
    ? { saved: parsed.data, problems: null }
    : { saved: null, problems };
}

/** The payload of `work_artifact.draft` for a report whose photos are all registered; null when the form breaks a rule. */
export function reportDraft(
  {
    reportId,
    jobId,
    form,
    changedAt,
  }: { reportId: string; jobId: string; form: ReportForm; changedAt?: string },
  authorId: string,
  photos: readonly { linkId: string; documentId: string }[],
): WorkArtifactDraftInput | null {
  const { saved } = checkedForm(form, changedAt);
  const draft = {
    ...saved,
    artifactId: reportId,
    revisionId: form.revisionId,
    authorId,
    jobId,
    photos,
  };
  return (saved && workArtifactDraftSchema.safeParse(draft).data) ?? null;
}
