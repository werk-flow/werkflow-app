import type { FieldSyncTodayAssignment } from '@werkflow/contracts/today';
import { requiredWorkArtifactFields } from '@werkflow/contracts/work-artifact-field-rules';
import {
  WORK_ARTIFACT_DRAFT_PHOTO_LIMIT,
  WORK_ARTIFACT_KINDS,
} from '@werkflow/contracts/work-artifact-types';
import { WORK_ARTIFACT_KIND_LABELS } from '@werkflow/copy/work-artifacts';
import { useNavigation } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Linking, StyleSheet, View } from 'react-native';
import { DELETE, STORAGE_FAILED } from '@/clock-messages';
import { confirmDeletion } from '@/components/questions';
import { ReportFieldInput, type FieldHandles } from '@/components/report-field-input';
import { ReportLines } from '@/components/report-lines';
import { ReportPhotos } from '@/components/report-photos';
import { RetryBanner } from '@/components/retry-banner';
import { Banner } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { ChoiceField } from '@/components/ui/choice-field';
import { Icon } from '@/components/ui/icon';
import { Heading, Text } from '@/components/ui/text';
import { choosePictures, picturesLeft, takePicture, type Picked } from '@/photos/phone-picker';
import type { TakenPhoto } from '@/photos/photos';
import {
  CAMERA_REFUSED,
  CHOOSE,
  CHOOSE_PHOTO,
  CREATE_REPORT,
  deletionQuestion,
  FORM_INVALID,
  INSTRUCTION,
  INSTRUCTION_SPOKEN,
  KIND,
  KIND_SPOKEN,
  NO_INSTRUCTION,
  NOT_SAVED_HERE,
  OPEN_SETTINGS,
  PHOTO_PROBLEMS,
  PHOTOS,
  PHOTOS_STAY,
  PICKER_FAILED,
  SAVE_REPORT,
  SENT_AFTER_SAVING,
  TAKE_PHOTO,
  VISIBILITY,
  VISIBILITY_LABELS,
  VISIBILITY_SPOKEN,
} from '@/report-messages';
import { SAVED_HERE } from '@/sending-messages';
import { COMMON_FIELDS, type ReportField } from '@/reports/report-fields';
import { checkedForm, shownFields, type ReportForm, type ReportProblems } from '@/reports/report-form';
import type { StoredReport } from '@/reports/report-store';
import type { OpenReport, PhotosTaken } from '@/reports/reports';
import {
  addReportPhotos,
  deleteReport,
  finishReport,
  leftReport,
  saveReportPhotos,
  writeReport,
} from '@/session/phone-session';

const KINDS = WORK_ARTIFACT_KINDS.map((kind) => [kind, WORK_ARTIFACT_KIND_LABELS[kind]] as const);
const VISIBILITIES = Object.entries(VISIBILITY_LABELS);

/** The photos of the open report, and what went wrong with the last ones. */
function Photos({
  form,
  report,
  stored,
  busy,
  setBusy,
}: {
  form: () => ReportForm;
  report: OpenReport;
  stored: StoredReport | null;
  /** Whether pictures are on their way into the report. */
  busy: boolean;
  setBusy: (busy: boolean) => void;
}) {
  const [problem, setProblem] = useState<PhotosTaken['problem'] | 'camera_refused' | 'failed'>(null);
  const [left, setLeft] = useState<readonly TakenPhoto[]>([]);
  const photos = stored?.photos ?? [];
  const room = WORK_ARTIFACT_DRAFT_PHOTO_LIMIT - photos.length;

  const settle = (taken: PhotosTaken) => {
    setProblem(taken.problem);
    setLeft(taken.left);
    if (taken.problem) AccessibilityInfo.announceForAccessibility(PHOTO_PROBLEMS[taken.problem]);
  };
  const add = async (pick: () => Promise<Picked>) => {
    setBusy(true);
    setProblem(null);
    // Android may end the app behind its camera. The stored report then says whose the picture is.
    await writeReport({ ...report, form: { ...form(), picking: true } });
    const picked = await pick();
    const now = { ...report, form: form() };
    if (typeof picked === 'string') {
      setProblem(picked);
      await writeReport(now);
    } else settle(await addReportPhotos(now, picked));
    setBusy(false);
  };
  const again = async () => {
    setBusy(true);
    settle(await saveReportPhotos(left));
    setBusy(false);
  };

  // The app ended while the camera or the library was open for this report.
  const wasPicking = report.form.picking === true;
  useEffect(() => {
    if (wasPicking) void add(picturesLeft);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, for the report the form opened with
  }, []);

  return (
    <View style={styles.section}>
      <Heading size="section">{PHOTOS}</Heading>
      <Text tone="quiet">{PHOTOS_STAY}</Text>
      <ReportPhotos photos={photos} editable />
      {problem === 'camera_refused' ? (
        <RetryBanner
          tone="info"
          message={CAMERA_REFUSED}
          label={OPEN_SETTINGS}
          retry={() => Linking.openSettings()}
        />
      ) : problem === 'failed' ? (
        <Text tone="danger">{PICKER_FAILED}</Text>
      ) : problem && left.length > 0 ? (
        <RetryBanner tone="error" message={PHOTO_PROBLEMS[problem]} retry={again} />
      ) : (
        problem && <Text tone="danger">{PHOTO_PROBLEMS[problem]}</Text>
      )}
      {room > 0 ? (
        <View style={styles.buttons}>
          <Button
            variant="outline"
            symbol="camera"
            label={TAKE_PHOTO}
            busy={busy}
            onPress={() => void add(takePicture)}
          />
          <Button
            variant="outline"
            symbol="images"
            label={CHOOSE_PHOTO}
            busy={busy}
            onPress={() => void add(() => choosePictures(room))}
          />
        </View>
      ) : (
        <Text tone="quiet">{PHOTO_PROBLEMS.too_many}</Text>
      )}
    </View>
  );
}

/**
 * The web's form of a new Arbeitsnachweis (components/auftraege/artifacts/work-artifact-form.tsx) for the
 * phone. Each change is stored at once, so a call or an empty battery costs nothing.
 */
export function ReportEditor({
  report,
  stored,
  job,
  close,
}: {
  report: OpenReport;
  /** The same report as the phone's store holds it; null before its first change. */
  stored: StoredReport | null;
  /** Its job, when it is one of today's: its instructions can be chosen. */
  job: FieldSyncTodayAssignment | null;
  close: () => void;
}) {
  const navigation = useNavigation();
  const [form, setForm] = useState(() => ({ ...report.form, picking: undefined }));
  // Photos and letters come at the same time, and each writes the whole form.
  const latest = useRef<ReportForm>(form);
  const [failed, setFailed] = useState(false);
  const [notDeleted, setNotDeleted] = useState(false);
  const [problems, setProblems] = useState<ReportProblems>({});
  const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState(false);
  const [inputs] = useState<FieldHandles>(() => new Map());

  useEffect(() => () => void leftReport(), []);
  const store = async (next: ReportForm) => setFailed(!(await writeReport({ ...report, form: next })));
  const change = (part: Partial<ReportForm>) => {
    const next = { ...latest.current, ...part };
    latest.current = next;
    setForm({ ...next, picking: undefined });
    void store(next);
  };
  const changeText = (key: string, value: string) => {
    change({ texts: { ...latest.current.texts, [key]: value } });
    const field = key.replace(/\.time$/, '');
    if (problems[field]) setProblems({ ...problems, [field]: '' });
  };

  const shown = shownFields(form);
  const required: ReadonlySet<string> = requiredWorkArtifactFields(form.kind);
  const fields = (list: readonly ReportField[]) =>
    list.map((field) => (
      <ReportFieldInput
        key={field.key}
        field={field}
        texts={form.texts}
        required={required.has(field.key)}
        error={problems[field.key] || undefined}
        inputs={inputs}
        change={changeText}
      />
    ));

  const save = async () => {
    const checked = checkedForm(latest.current);
    setProblems(checked.problems ?? {});
    if (checked.problems) {
      AccessibilityInfo.announceForAccessibility(FORM_INVALID);
      const [first] = [...COMMON_FIELDS, ...shown.kind].filter(({ key }) => checked.problems?.[key]);
      if (first) inputs.get(first.key)?.focus();
      return;
    }
    setBusy(true);
    const saved = await finishReport({ ...report, form: latest.current });
    setBusy(false);
    setFailed(!saved);
    if (saved) close();
  };
  const remove = async () => {
    // The list does not have the last letters yet.
    if (!stored || !(await confirmDeletion(deletionQuestion({ ...stored, form: latest.current })))) return;
    setBusy(true);
    const deleted = await deleteReport(report.reportId);
    setBusy(false);
    setNotDeleted(!deleted);
    // Back to the Einsatz or „Heute“, unless the person went there already.
    if (deleted && navigation.isFocused()) navigation.goBack();
  };

  return (
    <View style={styles.form}>
      <View style={styles.title}>
        <Heading size="page">{CREATE_REPORT}</Heading>
        <Text tone="quiet">{form.jobLabel}</Text>
      </View>
      <ChoiceField
        label={KIND}
        spoken={KIND_SPOKEN}
        options={KINDS}
        value={form.kind}
        placeholder={CHOOSE}
        optional
        onChange={(value) => {
          const kind = WORK_ARTIFACT_KINDS.find((candidate) => candidate === value);
          setProblems({});
          if (kind) change({ kind });
        }}
      />
      <ChoiceField
        label={VISIBILITY}
        spoken={VISIBILITY_SPOKEN}
        options={VISIBILITIES}
        value={form.visibility}
        placeholder={CHOOSE}
        optional
        onChange={(value) =>
          change({ visibility: value === 'customer_facing' ? 'customer_facing' : 'internal_only' })
        }
      />
      {fields(COMMON_FIELDS)}
      {job && job.instructions.length > 0 && (
        <ChoiceField
          label={INSTRUCTION}
          spoken={INSTRUCTION_SPOKEN}
          options={[
            ['', NO_INSTRUCTION],
            ...job.instructions.map(({ id, content }) => [id, content] as const),
          ]}
          value={form.texts.instructionItemId ?? ''}
          placeholder={NO_INSTRUCTION}
          optional
          onChange={(value) => changeText('instructionItemId', value)}
        />
      )}
      {fields(shown.kind)}
      {form.kind === 'measurement' && (
        <ReportLines
          lines={form.lines}
          problems={problems}
          change={(lines) => {
            setProblems({});
            change({ lines });
          }}
        />
      )}
      {fields(shown.customer)}
      <Photos form={() => latest.current} report={report} stored={stored} busy={adding} setBusy={setAdding} />
      <View style={styles.end}>
        {failed ? (
          <RetryBanner tone="error" message={NOT_SAVED_HERE} retry={() => store(latest.current)} />
        ) : (
          <>
            {stored && (
              <View testID="report-saved-here" style={styles.saved}>
                <Icon symbol="check" size={16} role="muted-foreground" />
                <Text tone="quiet">{SAVED_HERE}</Text>
              </View>
            )}
            <Text tone="quiet">{SENT_AFTER_SAVING}</Text>
          </>
        )}
        {Object.values(problems).some(Boolean) && <Text tone="danger">{FORM_INVALID}</Text>}
        {/* A saved report may leave at once, so its last picture must be in it. */}
        <Button label={SAVE_REPORT} busy={busy || adding} onPress={() => void save()} />
        {notDeleted && <Banner tone="error" message={STORAGE_FAILED} />}
        {stored && (
          <View style={styles.remove}>
            <Button variant="danger" label={DELETE} busy={busy || adding} onPress={() => void remove()} />
          </View>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  form: { gap: 20 },
  title: { gap: 4 },
  section: { gap: 12 },
  buttons: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  end: { gap: 12 },
  saved: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  // Away from the button above it, so no thumb meets it by mistake.
  remove: { alignItems: 'flex-start', marginTop: 12 },
});
