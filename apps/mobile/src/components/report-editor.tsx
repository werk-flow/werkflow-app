import { requiredWorkArtifactFields } from '@werkflow/contracts/work-artifact-field-rules';
import {
  WORK_ARTIFACT_DRAFT_PHOTO_LIMIT,
  WORK_ARTIFACT_KINDS,
} from '@werkflow/contracts/work-artifact-types';
import { WORK_ARTIFACT_KIND_LABELS, WORK_ARTIFACT_LEGAL_NOTICE } from '@werkflow/copy/work-artifacts';
import { useNavigation } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { announceToWorker } from '@/components/worker-feedback';
import { Keyboard, Linking, StyleSheet, View } from 'react-native';
import { DELETE, STORAGE_FAILED, UNAVAILABLE_INSTRUCTION } from '@/clock-messages';
import { CustomerReview } from '@/components/customer-review';
import type { CustomerPreview } from '@/customer-decisions/decisions';
import { CHANGED, blockedPhotoMessage, REVIEW, UNSIGNED, WAIT_WRITES } from '@/decision-messages';
import { confirmDeletion } from '@/components/questions';
import { ReportFieldInput } from '@/components/report-field-input';
import { ReportLines } from '@/components/report-lines';
import { ReportPhotos } from '@/components/report-photos';
import { RetryBanner } from '@/components/retry-banner';
import { Banner } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { ChoiceField } from '@/components/ui/choice-field';
import { DictationForm } from '@/components/ui/dictation-row';
import { useMarkedFields } from '@/components/ui/marked-fields';
import { Icon } from '@/components/ui/icon';
import { Heading, Text } from '@/components/ui/text';
import { choosePictures, pickForReport, takePicture, type Picked } from '@/photos/phone-picker';
import { phonePhotoFiles } from '@/photos/phone-photo-files';
import { discardQuestion, discardImport } from '@/photos/photo-messages';
import {
  CAMERA_REFUSED,
  CHOOSE,
  CHOOSE_PHOTO,
  CREATE_REPORT,
  deletionQuestion,
  formProblem,
  INSTRUCTION,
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
  canRecoverPictures,
  reportPicker,
  deleteReport,
  discardReportPhotos,
  reportImport,
  reportDecisions,
  finishReport,
  leftReport,
  bindQuestion,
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
  const [problem, setProblem] = useState<'not_saved' | 'camera_refused' | 'failed' | null>(null);
  const batch = reportImport(report);
  const left = batch?.pending ? [] : (batch?.left ?? []);
  const [discardFailed, setDiscardFailed] = useState(false);
  const photos = stored?.photos ?? [];
  const room = WORK_ARTIFACT_DRAFT_PHOTO_LIMIT - photos.length;

  const settle = (taken: PhotosTaken) => {
    setProblem(taken.problem === 'not_saved' && !taken.left.length ? 'not_saved' : null);

    if (taken.problem) announceToWorker(PHOTO_PROBLEMS[taken.problem]);
  };
  const add = async (pick: (() => Promise<Picked>) | null) => {
    const current = bindQuestion();
    setBusy(true);
    setProblem(null);
    const prepare = (folder: boolean) =>
      pick
        ? writeReport({ ...report, form: { ...form(), picking: folder || undefined } })
        : canRecoverPictures(report, folder);
    const picked = await pickForReport(pick, prepare, current, phonePhotoFiles.removeSource, reportPicker);
    if (picked === null) {
      setProblem('not_saved');
      setBusy(false);
      return;
    }
    const now = { ...report, form: form() };
    if (typeof picked === 'string') {
      setProblem(picked);
      await writeReport(now);
    } else settle(await addReportPhotos(now, picked, true));
    setBusy(false);
  };
  const again = async () => {
    setBusy(true);
    if (await writeReport({ ...report, form: form() })) settle(await saveReportPhotos(left));
    setBusy(false);
  };

  const discard = async () => {
    const current = bindQuestion();
    if (!(await confirmDeletion(discardQuestion)) || !current()) return;
    setBusy(true);
    const done = await discardReportPhotos(report);
    setDiscardFailed(!done);
    if (done) setProblem(null);
    setBusy(false);
  };

  // The app ended while the camera or the library was open for this report.
  const wasPicking = report.form.picking === true;
  useEffect(() => {
    if (wasPicking && !reportImport(report)) void add(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, for the report the form opened with
  }, []);

  return (
    <View style={styles.section}>
      <Heading size="section">{PHOTOS}</Heading>
      <Text tone="quiet">{PHOTOS_STAY}</Text>
      <ReportPhotos photos={photos} editable parent="draft" />
      {discardFailed && <Banner tone="error" message={STORAGE_FAILED} />}
      {problem === 'camera_refused' ? (
        <RetryBanner
          tone="info"
          message={CAMERA_REFUSED}
          label={OPEN_SETTINGS}
          retry={() => Linking.openSettings()}
        />
      ) : problem === 'failed' ? (
        <Text tone="danger">{PICKER_FAILED}</Text>
      ) : (
        problem && <Text tone="danger">{PHOTO_PROBLEMS[problem]}</Text>
      )}
      {batch?.rejected && <Text tone="danger">{PHOTO_PROBLEMS[batch.rejected]}</Text>}
      {left.length > 0 && (
        <RetryBanner tone="error" message={PHOTO_PROBLEMS.not_saved} retry={again} waits={busy} />
      )}
      {(batch?.rejected || left.length > 0) && (
        <Button variant="danger" label={discardImport} busy={busy} onPress={() => void discard()} />
      )}
      {left.length > 0 ? null : room > 0 ? (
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
  instructions,
  close,
}: {
  report: OpenReport;
  /** The same report as the phone's store holds it; null before its first change. */
  stored: StoredReport | null;
  instructions: readonly { id: string; content: string }[];
  close: () => void;
}) {
  const navigation = useNavigation();
  const [form, setForm] = useState(() => ({ ...report.form, picking: undefined }));
  // Photos and letters come at the same time, and each writes the whole form.
  const latest = useRef<ReportForm>(form);
  const [storage, setStorage] = useState<'pending' | 'saved' | 'failed'>('saved');
  const [preview, setPreview] = useState<CustomerPreview | null>(null);
  const [previewFailure, setPreviewFailure] = useState<string | null>(null);
  const [notDeleted, setNotDeleted] = useState(false);
  const [problems, setProblems] = useState<ReportProblems>({});
  const saving = useRef(false);
  const [busy, setBusy] = useState(false);
  const [picking, setAdding] = useState(false);
  const batch = reportImport(report);
  const adding = picking || Boolean(batch?.pending);
  const instruction = form.texts.instructionItemId ?? '';
  const { marked, requestFocus } = useMarkedFields();

  // The editor is keyed by report and keeps its opening revision until it closes.
  const [store] = useState(() => async (next: ReportForm) => {
    setStorage('pending');
    const saved = await writeReport({ ...report, form: next });
    if (latest.current === next) setStorage(saved ? 'saved' : 'failed');
  });
  useEffect(() => {
    // Back can leave a failed edit in memory. Give that edit another chance on reopening.
    if (report.unsaved) void store(latest.current);
    return () => void leftReport();
  }, [report.unsaved, store]);
  const change = (part: Partial<ReportForm>) => {
    if (saving.current) return;
    setPreviewFailure(null);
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
        editable={!busy}
        key={field.key}
        field={field}
        texts={form.texts}
        required={required.has(field.key)}
        error={problems[field.key] || undefined}
        marked={marked}
        change={changeText}
      />
    ));

  const waiting = storage !== 'saved' || adding || Boolean(batch);
  const review = async () => {
    Keyboard.dismiss();
    const open = { ...report, form: latest.current };
    const current = bindQuestion();
    setPreviewFailure(null);
    try {
      let failure: string = CHANGED;
      const shown = await reportDecisions.preview(open, WORK_ARTIFACT_LEGAL_NOTICE, (position) => {
        failure = blockedPhotoMessage(position);
      });
      if (shown && current() && navigation.isFocused() && open.form === latest.current) {
        setPreview(shown);
        return;
      }
      setPreviewFailure(failure);
      announceToWorker(failure);
    } catch {
      setPreviewFailure(STORAGE_FAILED);
    } finally {
      saving.current = false;
      setBusy(false);
    }
  };
  const save = async (sign = false) => {
    if (saving.current || picking || reportImport(report)) return;
    const checked = checkedForm(latest.current);
    setProblems(checked.problems ?? {});
    if (checked.problems) {
      announceToWorker(formProblem(latest.current.kind, checked.problems));
      requestFocus();
      return;
    }
    saving.current = true;
    setBusy(true);
    if (sign) return review();
    const saved = await finishReport({ ...report, form: latest.current });
    setBusy(false);
    if (!saved) {
      setStorage('failed');
      saving.current = false;
    } else close();
  };
  const remove = async () => {
    // The list does not have the last letters yet.
    const current = bindQuestion();
    if (
      !stored ||
      !(await confirmDeletion(deletionQuestion({ ...stored, form: latest.current }))) ||
      !current()
    )
      return;
    setBusy(true);
    const deleted = await deleteReport(report.reportId);
    setBusy(false);
    setNotDeleted(!deleted);
    // Back to the Einsatz or „Heute“, unless the person went there already.
    if (deleted && navigation.isFocused()) navigation.goBack();
  };

  return (
    // Keep the native parent when busy clears. Android still holds its children as the screen leaves.
    <View style={styles.form} collapsable={false} pointerEvents={busy ? 'none' : 'auto'}>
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
      {(instructions.length > 0 || instruction !== '') && (
        <ChoiceField
          label={INSTRUCTION}
          options={[['', NO_INSTRUCTION], ...instructions.map(({ id, content }) => [id, content] as const)]}
          value={instruction}
          placeholder={UNAVAILABLE_INSTRUCTION}
          ref={problems.instructionItemId ? marked : null}
          error={problems.instructionItemId}
          optional
          onChange={(value) => changeText('instructionItemId', value)}
        />
      )}
      <DictationForm>
        {fields(shown.kind)}
        {form.kind === 'measurement' && (
          <ReportLines
            editable={!busy}
            marked={marked}
            lines={form.lines}
            problems={problems}
            change={(update) => {
              setProblems({});
              change({ lines: update(latest.current.lines) });
            }}
          />
        )}
        {fields(shown.customer)}
      </DictationForm>
      <Photos form={() => latest.current} report={report} stored={stored} busy={adding} setBusy={setAdding} />
      <View style={styles.end}>
        {storage === 'failed' ? (
          <RetryBanner tone="error" message={NOT_SAVED_HERE} retry={() => store(latest.current)} />
        ) : (
          <>
            {stored && storage === 'saved' && !adding && !batch && (
              <View testID="report-saved-here" style={styles.saved}>
                <Icon symbol="check" size={16} role="muted-foreground" />
                <Text tone="quiet">{SAVED_HERE}</Text>
              </View>
            )}
            {form.visibility === 'internal_only' && <Text tone="quiet">{SENT_AFTER_SAVING}</Text>}
          </>
        )}
        {Object.values(problems).some(Boolean) && (
          <Text tone="danger">{formProblem(form.kind, problems)}</Text>
        )}
        {form.visibility === 'customer_facing' && (
          <>
            {waiting ? (
              <Text tone="quiet">{WAIT_WRITES}</Text>
            ) : (
              <>
                {previewFailure && <Banner tone="error" message={previewFailure} />}
                <Button variant="outline" label={REVIEW} busy={busy} onPress={() => void save(true)} />
              </>
            )}
            <Text tone="quiet">{UNSIGNED}</Text>
          </>
        )}
        {preview && <CustomerReview preview={preview} back={() => setPreview(null)} close={close} />}
        {/* A saved report may leave at once, so its last picture must be in it. */}
        <Button label={SAVE_REPORT} busy={busy || adding || Boolean(batch)} onPress={() => void save()} />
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
