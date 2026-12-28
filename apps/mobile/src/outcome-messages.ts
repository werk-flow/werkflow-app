import { VISIT_OUTCOME_LABELS } from '@werkflow/copy/visit-outcome';
import type { CompletionGate, JobVisitOutcomePayload } from '@werkflow/contracts/visit-outcome';
import { BERLIN_TIME_ZONE } from '@werkflow/domain/berlin';
import { DRAFT_NO_ACCESS_KEPT_MS } from '@werkflow/domain/draft-limits';
import {
  GOES_WITH_SIGNAL,
  KEEP_OPEN,
  NO_ANSWER_YET,
  NOT_ARRIVED,
  SAVED_HERE,
  SENDING,
  UNREADABLE,
} from '@/sending-messages';
import { waitsForDecisionSender } from '@/outbox/unsent-work';
import type { OutcomeProblem } from '@/visit-outcome/outcome-form';
import { NO_ACCESS } from '@/store/refusals';
import { stopBefore, type StoredOutcome } from '@/visit-outcome/outcome-store';
import { executionWord } from '@/visit-messages';
import { takesWork } from '@/visit-states';

// The German sentences of how a visit ended. The outcomes and reasons are `@werkflow/copy/visit-outcome`'s,
// which the office reads too. What keeps a job from completing is said as on the web
// (components/auftraege/lifecycle/work-lifecycle-completion-gate-list.tsx) as far as the phone knows as much:
// the server names its gates without a count. Every other sentence is new (werk-flow/werkflow-planning#730),
// and lib/conventions/phone-clock-words.test.ts lists it.

/** The way in, from the signed-off picture. */
export const FINISH_VISIT = 'Einsatz abschließen';
export const OUTCOME_QUESTION = 'Wie ist der Einsatz ausgegangen?';
/** What a report does, before it is sent. */
export const OUTCOME_EFFECTS: Record<JobVisitOutcomePayload['outcome'], string> = {
  done: 'Damit ist der Auftrag für alle abgeschlossen, die daran arbeiten. Danach steht die Übergabe an.',
  partial: 'Der Auftrag bleibt offen. Das Büro sieht, was noch fehlt, und plant den nächsten Schritt.',
  not_possible: 'Der Auftrag bleibt offen. Das Büro sieht den Grund und klärt, wie es weitergeht.',
};
export const OPEN_POINT = 'Was ist noch offen?';
export const REASON = 'Woran lag es?';
export const OUTCOME_PROBLEMS: Record<OutcomeProblem, string> = {
  openPoint: 'Bitte beschreibe kurz, was noch offen ist (mindestens 3 Zeichen).',
  reason: 'Bitte wähle einen Grund.',
  note: 'Bitte beschreibe den Grund kurz (mindestens 3 Zeichen).',
};
export const END_AND_FINISH = 'Zeit beenden und abschließen';
export const TIME_RUNS_ON = 'Deine Zeit läuft weiter, bis du sie beendest.';
export const END_REFUSED =
  'Deine Zeit konnte nicht beendet werden. Prüfe sie unter „Meine Zeit“ und versuche es erneut.';
export const NOT_SAVED =
  'Deine Meldung konnte nicht auf diesem Gerät gespeichert werden. Bitte versuche es erneut.';
export const ALREADY_SENT = {
  title: 'Meldung schon abgeschickt',
  message: 'Du kannst sie nicht mehr ändern. Wie sie steht, siehst du beim Einsatz.',
};
/** Where a link leads to a job that takes no report, or one the phone does not hold. */
export const NO_REPORT = 'Zu diesem Auftrag kannst du gerade nichts melden.';

export const YOUR_REPORT = 'Deine Meldung';
export const CHANGE = 'Ändern';
export const END_TIME = 'Zeit beenden';
export const JOB_ON_WEB = 'Auftrag im Browser öffnen';
export const SEALED = {
  title: ALREADY_SENT.title,
  message: 'Du kannst die Meldung nicht mehr löschen.',
};
export const OPEN_OUTCOMES = 'Offene Meldungen zu Einsätzen';
export const ATTACH_FAILED =
  'Eine Meldung ist auf diesem Gerät gespeichert, konnte aber nicht zum Senden vorbereitet werden.';
export const LIST_FAILED = 'Deine Meldungen auf diesem Gerät konnten nicht gelesen werden.';
/** Under the header of any other screen (stopped-work.ts). */
export const OUTCOME_STOPPED = 'Eine Meldung zu einem Einsatz wurde nicht übertragen.';
export const deletionQuestion = {
  title: 'Meldung löschen?',
  message: 'Das Büro erfährt dann nicht, wie der Einsatz ausgegangen ist.',
};

/** Of a report the server has. */
export function arrivedHint(outcome: JobVisitOutcomePayload['outcome'], state?: string): string {
  if (outcome !== 'done') return 'Das Büro prüft den Besuch.';
  const completed = 'Der Auftrag ist abgeschlossen.';
  return state === 'handed_over' ? completed : `${completed} Als Nächstes folgt die Übergabe.`;
}

export const GATES_INTRO = 'Vor dem Abschließen ist noch offen:';
/** `step` is who clears it: the person here, the person in the browser, or somebody else. */
type GateWords = { sentence: string; hint: string | null; step: 'endTime' | 'web' | null };
const GATES: Record<Exclude<CompletionGate, 'running_clock'>, GateWords> = {
  open_required_instructions: {
    sentence: 'Ein erforderlicher Arbeitsschritt ist offen.',
    hint: 'Hake ihn im Browser unter „Arbeitsschritte“ ab.',
    step: 'web',
  },
  reopened_predecessors: {
    sentence: 'Ein erledigter Schritt hängt an einem Vorgänger, der wieder offen ist.',
    hint: 'Erledige den Vorgänger im Browser unter „Arbeitsschritte“.',
    step: 'web',
  },
  missing_evidence: {
    sentence: 'Ein Pflichtnachweis fehlt.',
    hint: 'Erfasse ihn im Browser unter „Arbeitsnachweise“ und ordne ihn unter „Nachweiserwartung erfüllen“ zu.',
    step: 'web',
  },
  open_blockers: {
    sentence: 'Ein Blocker ist offen, oder der Auftrag ist geparkt.',
    hint: 'Bist du dafür zuständig, kläre es im Browser. Sonst macht es das Büro.',
    step: 'web',
  },
  open_completion_dependencies: {
    sentence: 'Eine Abschlussvoraussetzung ist offen.',
    hint: 'Das muss das Büro klären.',
    step: null,
  },
  open_start_dependencies: {
    sentence: 'Eine Startvoraussetzung ist offen.',
    hint: 'Das muss das Büro klären.',
    step: null,
  },
};
const isGate = (gate: string): gate is keyof typeof GATES => Object.hasOwn(GATES, gate);

/** What a gate says and who clears it. `ownTime`: the person's own time runs on the job. */
export function gateWords(gate: string, ownTime: boolean): GateWords {
  if (gate === 'running_clock')
    return ownTime
      ? { sentence: 'Deine Zeit läuft noch auf diesem Auftrag.', hint: null, step: 'endTime' }
      : {
          // The person's own may have ended since the server said it.
          sentence: 'Beim Senden lief noch eine Zeiterfassung auf diesem Auftrag.',
          hint: 'Sobald sie beendet ist, kannst du abschließen.',
          step: null,
        };
  return isGate(gate)
    ? GATES[gate]
    : {
        sentence: 'Am Auftrag ist noch etwas offen.',
        hint: 'Was es ist, siehst du im Browser.',
        step: 'web',
      };
}

const DATE = new Intl.DateTimeFormat('de-DE', { timeZone: BERLIN_TIME_ZONE, dateStyle: 'medium' });

/** What the phone knows of the job beside the report. */
type JobNow = { gone?: boolean; state: string | null; timeStopped: boolean };
/** What a report on the phone shows, and which steps are offered for it. */
export type OutcomeView = {
  state: 'waiting' | 'sending' | 'problem';
  label: string;
  hint: string;
  gates: readonly string[];
  steps: { change: boolean; send: 'now' | 'again' | null; remove: boolean };
};
const ALL = { change: true, send: null, remove: true } as const;
const ONLY_DELETE = { change: false, send: null, remove: true } as const;

/** What a report waits for, and what it says when that goes no further without its person. */
const WAITS_FOR: Record<StoredOutcome['ahead'][number]['what'], [waits: string, stopped: string]> = {
  time: [
    'Deine Meldung wartet, bis deine Zeiten übertragen sind.',
    'Deine Meldung wartet auf Zeiten, die nicht erfasst wurden. Öffne die Uhr, um sie zu klären.',
  ],
  reports: [
    'Deine Meldung wartet, bis deine Arbeitsnachweise zu diesem Auftrag übertragen sind.',
    'Deine Meldung wartet auf einen Arbeitsnachweis zu diesem Auftrag, der nicht übertragen wurde. Kläre zuerst den Arbeitsnachweis.',
  ],
  photos: [
    'Deine Meldung wartet, bis die Fotos zu diesem Auftrag übertragen sind.',
    'Deine Meldung wartet auf ein Foto zu diesem Auftrag, das nicht übertragen wurde. Kläre zuerst das Foto.',
  ],
  decisions: [
    'Deine Meldung wartet, bis die Kundenentscheidungen zu diesem Auftrag übertragen sind.',
    'Deine Meldung wartet auf eine Kundenentscheidung, die nicht übertragen wurde. Prüfe zuerst den Arbeitsnachweis.',
  ],
  material: [
    'Deine Meldung wartet, bis deine Materialbuchungen zu diesem Auftrag übertragen sind.',
    'Deine Meldung wartet auf eine Materialbuchung zu diesem Auftrag, die nicht übertragen wurde. Kläre zuerst die Buchung.',
  ],
};

function pendingView({ ahead, state }: StoredOutcome, sending: boolean, timeStopped: boolean): OutcomeView {
  // What needs the person is said before what only takes time.
  const stop = stopBefore({ ahead }, timeStopped);
  const first = stop ?? ahead[0];
  const [waits, stops] = first ? WAITS_FOR[first.what] : [GOES_WITH_SIGNAL, ''];
  const gates: string[] = [];
  const steps = state === 'sent' ? { change: false, remove: false, send: null } : ALL;
  if (stop) return { state: 'problem', label: NOT_ARRIVED, hint: stops, gates, steps };
  if (sending && !first)
    return {
      state: 'sending',
      label: SENDING,
      hint: KEEP_OPEN,
      gates,
      steps,
    };
  return {
    state: 'waiting',
    label: state === 'sent' ? NO_ANSWER_YET : SAVED_HERE,
    hint: waits,
    gates,
    steps: { ...steps, send: sending || waitsForDecisionSender(ahead) ? null : 'now' },
  };
}

/** Why the server did not take the report, and what its person can do. */
function stoppedView({ reason, gates, since, report }: StoredOutcome, state: string | null) {
  const again = { ...ALL, send: 'again' } as const;
  const jobTakes = state === null || takesWork(state);
  const said = report ? `„${VISIT_OUTCOME_LABELS[report.outcome]}“` : 'etwas';
  if (!jobTakes && reason !== NO_ACCESS && reason !== 'not_found')
    return {
      hint: `Du hast ${said} gemeldet, aber der Auftrag steht jetzt auf „${executionWord(state)}“. Deine Meldung wurde nicht übernommen. Stimmt der Stand nicht, sprich mit dem Büro.`,
      steps: ONLY_DELETE,
    };
  if (reason === 'completion_blocked')
    return {
      hint: 'Der Auftrag lässt sich noch nicht abschließen. Ist alles geklärt, sende deine Meldung erneut.',
      gates,
      steps: again,
    };
  if (reason === 'version_conflict')
    return {
      hint: 'Der Auftrag wurde gerade von jemand anderem geändert. Sende deine Meldung erneut.',
      steps: again,
    };
  if (reason === 'office_changed')
    return {
      hint: `Du hast ${said} gemeldet, aber der Auftrag wurde inzwischen geändert. Deine Meldung wurde nicht übernommen. Passt sie noch, sende sie erneut.`,
      steps: again,
    };
  if (reason === NO_ACCESS) {
    const gone = DATE.format(new Date(Date.parse(since) + DRAFT_NO_ACCESS_KEPT_MS));
    const why = jobTakes
      ? 'Du hast keinen Zugriff mehr auf diesen Auftrag.'
      : 'Der Auftrag war schon geschlossen, bevor du gemeldet hast.';
    return {
      hint: `${why} Deine Meldung wird nicht übertragen und am ${gone} von diesem Gerät gelöscht.`,
      steps: ONLY_DELETE,
    };
  }
  if (reason === 'not_found')
    return { hint: 'Diesen Auftrag gibt es nicht mehr. Lösche deine Meldung.', steps: ONLY_DELETE };
  if (reason === 'invalid' || reason === 'idempotency_conflict')
    return { hint: 'Deine Meldung wurde so nicht angenommen. Ändere sie oder lösche sie.', steps: ALL };
  return { hint: 'Deine Meldung konnte nicht übertragen werden. Sende sie erneut.', steps: again };
}

export function outcomeView(outcome: StoredOutcome, sending: boolean, job: JobNow): OutcomeView {
  if (job.gone && outcome.reason !== NO_ACCESS)
    return {
      state: 'problem',
      label: outcome.state === 'sent' ? NO_ANSWER_YET : NOT_ARRIVED,
      hint: 'Du hast keinen Zugriff mehr auf diesen Auftrag.',
      gates: [],
      steps: { ...ONLY_DELETE, remove: outcome.state !== 'sent' },
    };
  if (outcome.state === 'sent' && outcome.ahead.length === 0)
    return {
      state: sending ? 'sending' : 'waiting',
      label: sending ? SENDING : NO_ANSWER_YET,
      hint: 'Deine Meldung ist abgeschickt. Bis die Antwort da ist, kannst du sie nicht ändern.',
      gates: [],
      steps: { change: false, send: 'now', remove: false },
    };
  if (!outcome.report && outcome.state !== 'sent')
    return {
      state: 'problem',
      label: UNREADABLE,
      hint: 'Diese Version der App kann deine Meldung nicht lesen. Aktualisiere die App.',
      gates: [],
      steps: ONLY_DELETE,
    };
  if (outcome.state === 'saved' || outcome.state === 'sent')
    return pendingView(outcome, sending, job.timeStopped);
  return { state: 'problem', label: NOT_ARRIVED, gates: [], ...stoppedView(outcome, job.state) };
}
