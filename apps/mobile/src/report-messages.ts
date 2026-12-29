import { WORK_ARTIFACT_KIND_LABELS } from '@werkflow/copy/work-artifacts';
import { KIND_FIELDS } from '@/reports/report-fields';
import type { ReportForm, ReportProblems } from '@/reports/report-form';
import {
  WORK_ARTIFACT_DRAFT_PHOTO_LIMIT,
  WORK_ARTIFACT_KINDS,
} from '@werkflow/contracts/work-artifact-types';
import { DRAFT_NO_ACCESS_KEPT_MS } from '@werkflow/domain/draft-limits';
import {
  deleteWithUploads,
  unsafePhoto,
  retryOnSave,
  retryWithReport,
  uncertainPhoto,
  unreadableDeletion,
  replayAfterLimit,
} from '@/photos/photo-messages';
import type { PhotosTaken, ReportsState } from '@/reports/reports';
import {
  canRemoveReport,
  NO_ACCESS,
  PAST_LIMIT,
  REFERENCE_GONE,
  type StoredReport,
} from '@/reports/report-store';
import { shownMoment } from '@/reports/typed-moment';
import {
  ARRIVED,
  GOES_WITH_SIGNAL,
  KEEP_OPEN,
  NO_ANSWER_YET,
  NOT_ARRIVED,
  SAVED_HERE,
  SENDING,
  UNREADABLE,
} from '@/sending-messages';

// The German sentences of the Arbeitsnachweis. They are the web's, word for word, where it has one
// (components/auftraege/artifacts/). lib/conventions/phone-report-words.test.ts compares them and lists
// the phone's own (werk-flow/werkflow-planning#703). The fields' labels are in reports/report-fields.ts.

export const REPORT_TITLE = 'Arbeitsnachweis';
export const CREATE_REPORT = 'Arbeitsnachweis erstellen';
export const SAVE_REPORT = 'Als Entwurf speichern';
export const ON_THIS_DEVICE = 'Auf diesem Gerät';
export const EDIT = 'Bearbeiten';
export const LIST_FAILED = 'Die Entwürfe auf diesem Gerät konnten nicht gelesen werden.';
/** Between the header and a report that stopped. */
export const REPORT_STOPPED = 'Ein Arbeitsnachweis wurde nicht übertragen.';
export const OPEN_REPORT = 'Arbeitsnachweis öffnen';
/** On „Heute“, over those of jobs that are none of today's. */
export const OPEN_DRAFTS = 'Angefangene Arbeitsnachweise';

export const KIND = 'Art';
export const KIND_SPOKEN = 'Art des Arbeitsnachweises';
export const VISIBILITY = 'Sichtbarkeit';
export const VISIBILITY_SPOKEN = 'Sichtbarkeit des Arbeitsnachweises';
export const VISIBILITY_LABELS = {
  internal_only: 'Nur intern',
  customer_facing: 'Für Kundendokumentation',
} as const;
export const INSTRUCTION = 'Zugehöriger Arbeitsschritt';
export const NO_INSTRUCTION = 'Keine direkte Zuordnung';
export const TIME = 'Uhrzeit';
export const CHOOSE = 'Auswählen';
export const LINES = 'Positionen';
export const ADD_LINE = 'Position ergänzen';
export const REMOVE_LINE = 'Aufmaßposition entfernen';
export const LINE_DESCRIPTION = 'Bezeichnung';
export const LINE_QUANTITY = 'Menge';
export const LINE_UNIT = 'Einheit';
export const LINE_UNIT_SPOKEN = 'Aufmaßeinheit';
export const LINE_LOCATION = 'Ort';

export const DAY_INVALID = 'Bitte gib ein gültiges Datum an.';
export const MOMENT_INVALID = 'Bitte gib Datum und Uhrzeit an.';
export const MINUTES_INVALID = 'Bitte gib die Zeit in ganzen Minuten an.';
export const FIELD_INVALID = 'Bitte prüfe diese Angabe.';
export const TEXT_INVALID = 'Ein Zeichen lässt sich nicht speichern. Bitte gib den Text neu ein.';
/** A kind switch can hide text that still goes to the server. Name the way back to its field. */
export function formProblem(current: ReportForm['kind'], problems: ReportProblems): string {
  for (const kind of WORK_ARTIFACT_KINDS) {
    if (kind === current) continue;
    const field = KIND_FIELDS[kind].find(({ key }) => problems[key]);
    if (field) return `Wechsle zu „${WORK_ARTIFACT_KIND_LABELS[kind]}“ und prüfe das Feld „${field.label}“.`;
  }
  return 'Bitte prüfe die markierten Angaben.';
}

export const SENT_AFTER_SAVING =
  'Übertragen wird der Arbeitsnachweis erst, wenn du ihn als Entwurf speicherst.';
export const NOT_SAVED_HERE =
  'Der Entwurf konnte nicht auf diesem Gerät gespeichert werden. Deine letzte Eingabe ist nur in der offenen App.';

export const PHOTOS = 'Fotos';
export const PHOTOS_STAY = 'Jedes Foto bleibt auf diesem Gerät, bis es übertragen ist.';
export const TAKE_PHOTO = 'Foto aufnehmen';
export const CHOOSE_PHOTO = 'Aus der Galerie wählen';
export const NO_PREVIEW = 'Keine Vorschau';
export const OPEN_SETTINGS = 'Einstellungen öffnen';
export const CAMERA_REFUSED =
  'WerkFlow darf die Kamera nicht nutzen. Erlaube es in den Einstellungen oder wähle ein Foto aus der Galerie.';
export const PICKER_FAILED = 'Das hat nicht geklappt. Bitte versuche es erneut.';
export const PHOTO_PROBLEMS: Record<NonNullable<PhotosTaken['problem']>, string> = {
  not_saved:
    'Das Foto konnte nicht auf diesem Gerät gespeichert werden. Schaffe Platz und versuche es erneut.',
  too_large: 'Das Foto ist größer als 50 MB und kann nicht angehängt werden.',
  unsafe_photo: unsafePhoto,
  no_photo: 'Das ist kein Bild. Nimm ein Foto auf oder wähle eine Bilddatei.',
  too_many: `Ein Entwurf kann höchstens ${WORK_ARTIFACT_DRAFT_PHOTO_LIMIT} Fotos haben.`,
};
export const photoName = (position: number): string => `Foto ${position}`;
export const removePhotoLabel = (position: number): string => `${photoName(position)} entfernen`;
export const photoCount = (count: number): string => `${count} ${count === 1 ? 'Foto' : 'Fotos'}`;
export const PHOTO_MARKS = { registered: ARRIVED, stopped: NOT_ARRIVED } as const;

/** Before a photo leaves its report. One the server has stays in the job's documents. */
export const removePhotoQuestion = (position: number, state: string) => ({
  title: `${removePhotoLabel(position)}?`,
  message:
    state === 'registered'
      ? 'Es ist schon übertragen und bleibt in den Dokumenten des Auftrags. Nur in diesem Arbeitsnachweis fehlt es dann.'
      : uncertainPhoto,
});

/** Why a photo of a saved report did not get through, and what its person can do. */
export const photoStopped = (position: number, reason: string | null, parent: string): string =>
  reason === 'file_missing'
    ? parent === 'draft'
      ? `${photoName(position)} fehlt auf diesem Gerät. Entferne es und speichere den Entwurf.`
      : `${photoName(position)} fehlt auf diesem Gerät. Entferne es, dann wird der Entwurf übertragen.`
    : parent !== 'ready'
      ? `${photoName(position)} ${parent === 'draft' ? retryOnSave : retryWithReport}`
      : `${photoName(position)} wurde nicht angenommen. Sende es erneut oder entferne es, dann wird der Entwurf übertragen.`;

export function deletionQuestion({ form, photos, decision }: StoredReport): {
  title: string;
  message: string;
} {
  const warning =
    decision &&
    'Du löschst auch die Kundenentscheidung. Hat der Kunde unterschrieben, wird seine Unterschrift ebenfalls von diesem Gerät gelöscht.';
  if (!form)
    return {
      title: 'Nicht lesbaren Entwurf löschen?',
      message: [unreadableDeletion, warning].filter(Boolean).join(' '),
    };
  // The phone may reconnect and register a picture while the question is open.
  const hasPhotos = photos.length > 0;
  return {
    title: `Entwurf „${titleOf(form.texts.title)}“ löschen?`,
    message: [
      hasPhotos
        ? deleteWithUploads
        : 'Der Entwurf und seine Fotos sind nur auf diesem Gerät gespeichert. Nach dem Löschen sind sie nicht wiederherstellbar.',
      hasPhotos && 'Schon übertragene Fotos bleiben in den Dokumenten des Auftrags.',
      warning,
    ]
      .filter(Boolean)
      .join(' '),
  };
}

/** „AUF-2026-1 · Heizung warten“, or the title alone. */
export const jobLine = ({ jobNumber, title }: { jobNumber: string | null; title: string }): string =>
  [jobNumber, title].filter(Boolean).join(' · ');
export const titleOf = (title: string | undefined): string => title?.trim() || 'Ohne Titel';
export const UNREADABLE_TITLE = 'Entwurf lässt sich nicht öffnen';
/** Of a report that cannot be read, so nobody knows the job's name. */
export const OTHER_JOB = 'Anderer Auftrag';

/** Of a report the server has. The rest of its way is on the web. */
export const ARRIVED_HINT = 'Der Entwurf liegt jetzt beim Auftrag. Reiche ihn im Browser zur Prüfung ein.';

/** What a report on the phone shows, and which steps are offered for it. */
type ReportView = {
  state: 'open' | 'waiting' | 'sending' | 'problem';
  label: string;
  hint: string;
  steps: { edit: boolean; send: 'now' | 'again' | null; remove: boolean };
};

function stoppedHint({ reason, since }: StoredReport): string {
  if (reason === PAST_LIMIT)
    return 'Seit über 7 Tagen nicht übertragen. Sende den Entwurf erneut oder lösche ihn.';
  if (reason === REFERENCE_GONE)
    return 'Etwas, worauf sich der Entwurf bezogen hat, gibt es nicht mehr. Die Verknüpfung ist entfernt, Text und Fotos sind noch da. Sende ihn erneut.';
  if (reason === 'invalid')
    return 'Der Entwurf wurde so nicht angenommen. Ändere ihn oder aktualisiere die App, und sende ihn dann erneut.';
  return reason === NO_ACCESS
    ? `Du hast keinen Zugriff mehr auf diesen Auftrag. Der Entwurf wird nicht übertragen und am ${
        shownMoment(new Date(Date.parse(since) + DRAFT_NO_ACCESS_KEPT_MS)).day
      } von diesem Gerät gelöscht.`
    : 'Der Entwurf konnte nicht übertragen werden. Sende ihn erneut oder lösche ihn.';
}

export function reportView(report: StoredReport, sending: ReportsState['sending']): ReportView {
  const { state, form, photos, reason, decision } = report;
  const all = { edit: !decision, send: null, remove: canRemoveReport(report) };
  if (!form)
    return {
      state: 'problem',
      label: UNREADABLE,
      hint: 'Diese Version der App kann den Entwurf nicht lesen. Er bleibt auf diesem Gerät gespeichert und wird nicht übertragen.',
      steps: { ...all, edit: false },
    };
  if (state === 'sent' && reason === PAST_LIMIT)
    return {
      state: 'problem',
      label: NO_ANSWER_YET,
      hint: replayAfterLimit,
      steps: { edit: false, send: 'again', remove: false },
    };
  if (state === 'sent')
    return {
      state: sending ? 'sending' : 'waiting',
      label: sending ? SENDING : NO_ANSWER_YET,
      hint: 'Der Entwurf ist abgeschickt. Bis die Antwort da ist, kannst du ihn nicht ändern.',
      steps: { edit: false, send: 'now', remove: false },
    };
  if (state === 'draft')
    return {
      state: 'open',
      label: 'Entwurf auf dem Gerät',
      hint: SENT_AFTER_SAVING,
      steps: all,
    };
  const photoFailed = photos.some((photo) => photo.state === 'stopped');
  if (decision && reason !== NO_ACCESS && (state === 'stopped' || photoFailed))
    return {
      state: 'problem',
      label: NOT_ARRIVED,
      hint: 'Der Entwurf und die Kundenentscheidung bleiben auf diesem Gerät gespeichert.',
      steps: {
        ...all,
        send: decision.canResend && !photos.some((photo) => photo.reason === 'file_missing') ? 'again' : null,
      },
    };
  if (state === 'stopped')
    return reason === NO_ACCESS
      ? {
          state: 'problem',
          label: 'Kein Zugriff mehr',
          hint: stoppedHint(report),
          steps: { ...all, edit: false },
        }
      : { state: 'problem', label: NOT_ARRIVED, hint: stoppedHint(report), steps: { ...all, send: 'again' } };
  if (photoFailed)
    return {
      state: 'problem',
      label: NOT_ARRIVED,
      hint: 'Der Entwurf wartet, bis jedes seiner Fotos übertragen oder entfernt ist.',
      steps: all,
    };
  const uploaded = photos.filter((photo) => photo.state === 'registered').length;
  if (sending)
    return {
      state: 'sending',
      label: photos.length > 0 ? `Wird hochgeladen (${uploaded} von ${photos.length} Fotos)` : SENDING,
      hint: KEEP_OPEN,
      steps: { ...all, send: null },
    };
  return {
    state: 'waiting',
    label: SAVED_HERE,
    hint: GOES_WITH_SIGNAL,
    steps: { ...all, send: 'now' },
  };
}

/** Whether a report goes no further without its person. */
export const needsPerson = (report: StoredReport): boolean => reportView(report, false).state === 'problem';
