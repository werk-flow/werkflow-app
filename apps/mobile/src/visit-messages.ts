import { formatInventoryQuantity } from '@werkflow/copy/inventory-units';
import { WORK_ARTIFACT_KIND_LABELS } from '@werkflow/copy/work-artifacts';
import type { FieldWorkPack } from '@werkflow/contracts/work-pack';
import { openMaterialQuantity } from '@werkflow/domain/material-line';
import { visitTimes } from './heute/visits';

// The German words of an Einsatz. They are the web's, word for word, from its work pack of the same job
// (components/auftraege/work-pack/) and the sections it shows. lib/conventions/phone-visit-words.test.ts
// compares both sides and names the new words, which are marked here (werk-flow/werkflow-planning#703).

/** 23.12.2026 of a calendar date, whose digits stay as they are. */
const germanDay = (date: string): string => date.split('-').reverse().join('.');

type Job = Pick<FieldWorkPack['job'], 'plannedDate' | 'plannedTime'>;

/** When the job is: its visits of today, or else the day it is planned for. */
export function whenLine(visit: Parameters<typeof visitTimes>[0] | null, job: Job | null): string {
  if (visit) return `Heute ${visitTimes(visit)}`;
  if (!job?.plannedDate) return 'Noch kein Termin geplant';
  return `${germanDay(job.plannedDate)}${job.plannedTime ? `, ${job.plannedTime.slice(0, 5)} Uhr` : ''}`;
}

export const jobNumberLabel = (jobNumber: string | null): string => `Auftrag ${jobNumber ?? 'Ohne Nummer'}`;
export const HIGH_PRIORITY = 'Priorität Hoch';
export const ACCESS = 'Zugang:';
export const NO_ADDRESS = 'Keine Adresse hinterlegt';

/** The word of a code the server sent; `otherwise` for one this app version does not know. */
const wordOf = <Otherwise>(
  words: Readonly<Record<string, string>>,
  code: string,
  otherwise: Otherwise,
): string | Otherwise => (Object.hasOwn(words, code) ? (words[code] ?? otherwise) : otherwise);

/** @internal The comparison with the web reads the three lists. */
export const EXECUTION_WORDS = {
  not_started: 'Nicht begonnen',
  in_progress: 'In Ausführung',
  interrupted: 'Unterbrochen',
  execution_complete: 'Übergabe offen',
  handed_over: 'Übergeben',
  cancelled: 'Storniert',
};
/** @internal */
export const BLOCKER_WORDS = {
  customer: 'Kunde',
  material: 'Material',
  approval: 'Freigabe',
  capacity: 'Kapazität',
  site_access: 'Zugang zum Einsatzort',
  dependency: 'Abhängigkeit',
  external_trade: 'Fremdgewerk',
  safety: 'Sicherheit',
  internal_clarification: 'Interne Klärung',
  other: 'Sonstiges',
};
/** @internal */
export const EVIDENCE_STATUS_WORDS = {
  draft: 'Entwurf',
  submitted: 'Zur Prüfung',
  approved: 'Intern freigegeben',
  rejected: 'Abgelehnt',
  correction_requested: 'Korrektur angefordert',
  voided: 'Ungültig',
};
export const executionWord = (state: string): string =>
  wordOf(EXECUTION_WORDS, state, 'Arbeitsstand unbekannt');
export const evidenceKind = (kind: string): string | null => wordOf(WORK_ARTIFACT_KIND_LABELS, kind, null);
export const evidenceStatus = (status: string): string | null => wordOf(EVIDENCE_STATUS_WORDS, status, null);

/** The part about the clock, and its one step here. */
export const OWN_TIME = 'Meine Zeit';
export const CLOCK_STEPS = {
  start: 'Arbeitszeit starten',
  switch: 'Zu diesem Auftrag wechseln',
  end: 'Arbeitszeit beenden',
};

export const GOAL = 'Arbeitsziel';

type Item<List extends 'blockers' | 'instructions' | 'materialLines'> = FieldWorkPack[List]['items'][number];

export const BLOCKERS = 'Blocker & Parkplatz';
export function blockerWords({ kind, reason, details, nextReviewDate }: Item<'blockers'>) {
  const parked = kind === 'parking';
  return {
    title: parked ? 'Geparkt' : wordOf(BLOCKER_WORDS, reason ?? '', 'Kontext fehlt (Altbestand)'),
    details: details || 'Kein nächster Schritt beschrieben.',
    review: `Wiedervorlage: ${nextReviewDate ? germanDay(nextReviewDate.slice(0, 10)) : 'Ohne Datum'}`,
  };
}

export const INSTRUCTIONS = 'Arbeitsschritte';
/** New words, from the signed-off picture. */
export const doneCount = (items: readonly Item<'instructions'>[]): string =>
  `${items.filter(({ isCompleted }) => isCompleted).length} von ${items.length}`;
export const instructionState = (done: boolean): string => (done ? 'Erledigt' : 'Offen');
/** What the web says under an instruction in a group or one that may be left out; null under every other. */
export function instructionDetails({
  groupLabel,
  itemKind,
  requirementState,
}: Item<'instructions'>): string | null {
  const optional = requirementState === 'optional';
  if (!groupLabel && !optional) return null;
  const kind = itemKind === 'task' ? 'Aufgabe' : 'Checkliste';
  return [groupLabel, kind, optional ? 'Optional' : 'Erforderlich'].filter(Boolean).join(' · ');
}

export const EVIDENCE = 'Arbeitsnachweise';
export const DOCUMENTS = 'Dokumente & Bilder';
export const MATERIAL = 'Material';
export const materialQuantity = (value: number, unit: string): string =>
  formatInventoryQuantity(value, unit, 3);
export function materialFacts(line: Item<'materialLines'>): string[] {
  const booked = [
    [line.takenQuantity, 'entnommen'],
    [line.usedQuantity, 'verbraucht'],
    [line.returnedQuantity, 'zurück'],
  ] as const;
  const facts = booked.flatMap(([quantity, word]) =>
    quantity > 0 ? [`${materialQuantity(quantity, line.unit)} ${word}`] : [],
  );
  const open = openMaterialQuantity(line);
  if (open > 0 && line.usedQuantity + line.returnedQuantity > 0)
    facts.push(`${materialQuantity(open, line.unit)} noch offen`);
  return [
    ...(line.plannedQuantity > 0 ? [`Bedarf ${materialQuantity(line.plannedQuantity, line.unit)}`] : []),
    ...(facts.length > 0 ? [facts.join(' · ')] : []),
  ];
}

/** What stands in place of a list without entries: why it is empty, and what follows. */
export const EMPTY = {
  instructions: {
    title: 'Noch keine Arbeitsschritte vorhanden.',
    reason: 'Das Büro hat für diesen Auftrag keine Schritte angelegt.',
    nextStep: 'Frag im Zweifel im Büro nach.',
  },
  evidence: {
    title: 'Noch keine Arbeitsnachweise erfasst.',
    reason: 'Vor Ort hat noch niemand einen Nachweis angelegt.',
    nextStep: 'Nachweise vom Einsatz erscheinen hier, sobald sie erfasst sind.',
  },
  documents: {
    title: 'Noch keine Dokumente vorhanden.',
    reason: 'Hier hat noch niemand eine Datei abgelegt.',
    nextStep: 'Sobald Dokumente vorhanden sind, erscheinen sie hier.',
  },
  material: {
    title: 'Noch kein Material erfasst.',
    reason: 'Hier ist noch kein Material geplant oder entnommen.',
    nextStep: 'Geplantes und entnommenes Material erscheint hier.',
  },
} as const;
/** The web's next step where a new Arbeitsnachweis is offered, with the name of the phone's button. */
export const EVIDENCE_NEXT_STEP = 'Halte Bericht, Aufmaß oder Mangel über „Arbeitsnachweis erstellen“ fest.';
/** New words: the server cuts a list this long, and the phone must not pass it off as whole. */
export const LIST_CUT = 'Diese Liste ist gekürzt. Alle Einträge siehst du im Browser.';

/** New words: the phone keeps no document (decision 0013). */
export const DOCUMENTS_NEED_SIGNAL = 'Dokumente kannst du nur mit Netz öffnen.';
export const DOCUMENT_FAILURES = {
  offline: DOCUMENTS_NEED_SIGNAL,
  failed: 'Das Dokument konnte nicht geöffnet werden. Bitte versuche es erneut.',
  gone: 'Dieses Dokument gibt es hier nicht mehr.',
};

export const REFERENCE = 'Weitere Auftragsangaben';
export const SOURCE_NUMBER = 'Nummer im Altsystem';
export const PROJECT = 'Projekt';
export const NO_PROJECT = 'Dieser Auftrag gehört zu keinem Projekt.';

export const PACK_FAILED = 'Der Auftrag konnte nicht geladen werden';
/** Beside a pack the phone kept, when the server's answer failed. */
export const PACK_STALE = 'Der letzte geladene Stand bleibt sichtbar und kann veraltet sein.';
/** New words, after the web's sentence for the day. */
export const PACK_NOT_STORED = 'Dieser Auftrag ist auf diesem Gerät nicht für offline gespeichert.';
/** Without signal, about a job that neither the phone nor the day holds. */
export const NOT_ON_PHONE =
  'Dieser Auftrag ist ohne Netz nicht auf deinem Gerät. Ohne Netz siehst du nur deine Einsätze von heute.';
/** New words: the day names the job, and its pack never reached the phone. */
export const REST_NOT_HERE =
  'Mehr zu diesem Auftrag ist noch nicht auf deinem Gerät. Es wird geladen, sobald du wieder Netz hast.';
/** New words: the web leads to the list without a word. */
export const NOT_YOURS = {
  title: 'Dieser Auftrag gehört nicht mehr zu deinen Einsätzen.',
  hint: 'Frag im Büro nach, wenn du ihn noch brauchst.',
};
export const ALL_VISITS = 'Alle Einsätze von heute';

/** From a notice to the Einsatz it is about. */
export const OPEN_VISIT = 'Einsatz öffnen';
