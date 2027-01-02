import { formatBerlin, formatBerlinDateTime, formatGermanDate } from '@/lib/utils';
import { REQUEST_STATUS_LABELS, REQUEST_URGENCY_LABELS } from '@/lib/requests/types';
import { WORK_ARTIFACT_KIND_LABELS } from '@/lib/work-artifacts/types';
import { CALENDAR_DISPATCH_STATE_LABELS } from '@/lib/calendar/board';
import type { AttentionTask } from '@/lib/attention/types';

import type { AttentionApprovalTask, AttentionClientTask, AttentionWorkTask } from './aufgaben-task-row';

type Facts = Record<string, string | undefined | null>;

function dateLabel(date: string, businessDate: string | undefined) {
  const localYear = date.slice(0, 4) === businessDate?.slice(0, 4);
  return formatBerlin(date, localYear ? 'weekdayDayMonth' : 'weekdayDate').replace('., ', ' ');
}

// A bare timestamp or revision number would lose its meaning in the single-line summary.
const WITH_LABEL = new Set([
  'Version',
  'Wiedervorlage',
  'Letzter Einsatz',
  'Rückruf bis',
  'Fällig seit',
  'Fällig am',
  'Fällig',
  'Einsatz',
  'Bestätigung bis',
  'Löschung angefragt am',
]);
export function taskLine(task: AttentionTask, number: string | null) {
  return Object.entries(taskFacts(task, number))
    .map(([label, value]) => {
      if (!value) return null;
      if (label === 'Zuständig' && value !== 'Mir zugewiesen' && value !== 'Nicht zugewiesen')
        return 'Zuständig: ' + value;
      if (label === 'Neu' || label === 'Entfällt') return label + ': ' + value;
      return WITH_LABEL.has(label) ? label + ' ' + value : value;
    })
    .filter(Boolean)
    .join(' · ');
}

export function TaskFacts({ facts }: { facts: Facts }) {
  return (
    <dl className="grid gap-2">
      {Object.entries(facts).map(
        ([label, value]) =>
          value && (
            <div key={label} className="flex gap-4">
              <dt className="w-[150px] shrink-0 text-muted-foreground">{label}</dt>
              <dd className="min-w-0 wrap-anywhere">{value}</dd>
            </div>
          ),
      )}
    </dl>
  );
}

// Only a numbered target has a prefix. A separator inside the work title belongs to the title.
export function taskHeading(task: AttentionTask, title: string) {
  if (task.sourceType === 'client_request_open' || task.sourceType === 'client_request_callback_overdue')
    return { title: task.summary, number: task.requestNumber };
  if (
    task.sourceType === 'job_visit_review' ||
    task.sourceType === 'work_handover_review' ||
    task.sourceType === 'job_past_last_visit'
  ) {
    const number =
      task.sourceType === 'work_handover_review'
        ? task.targetNumber
        : decodeURIComponent(task.jobHref.split('/').at(-1) ?? '');
    const prefix = number && title.startsWith(number + ' · ') ? number : null;
    const name = prefix ? title.slice(prefix.length + 3) : title;
    const project = task.sourceType === 'work_handover_review' && task.targetType === 'project';
    return { title: name.trim() || (project ? 'Projekt ohne Titel' : 'Auftrag ohne Titel'), number: prefix };
  }
  return { title, number: null };
}

export function taskFacts(task: AttentionTask, number: string | null, businessDate?: string): Facts {
  if (task.sourceType === 'job_visit_review')
    return {
      Ergebnis: (task.outcome === 'partial' ? 'Teilweise erledigt: ' : 'Nicht möglich: ') + task.detail,
      Auftrag: number,
      'Gemeldet von': task.reporterName,
      'Gemeldet am': formatBerlinDateTime(task.reportedAt),
      Wartung: task.maintenanceHref ? 'Wartungsergebnis eintragen' : null,
    };
  if (task.sourceType === 'organization_join_request') return { 'E-Mail': task.email };
  if (task.sourceType === 'site_access_proposal')
    return {
      'Vorgeschlagen von': task.proposerName,
      Datum: formatGermanDate(task.proposedAt),
      Auftrag: task.jobNumber,
    };
  if (task.sourceType === 'account_deletion_request')
    return { 'Löschung angefragt am': formatGermanDate(task.requestedAt) };
  if (task.sourceType === 'job_past_last_visit')
    return {
      Auftrag: number,
      'Letzter Einsatz': formatGermanDate(task.lastVisitDate),
      Status: 'Noch nicht abgeschlossen',
    };
  if (task.sourceType === 'order_extra_open')
    return {
      Bezug: task.targetLabel,
      Preis: task.priceStatus === 'disputed' ? 'Strittig' : 'Noch nicht bepreist',
    };
  if (task.sourceType === 'maintenance_due')
    return {
      [task.overdue ? 'Fällig seit' : 'Fällig am']: formatGermanDate(task.dueDate),
      Einsatzort: task.siteName,
    };
  if (task.sourceType === 'planning_visit_replan')
    return {
      Datum: formatGermanDate(task.date),
      Uhrzeit: task.time && task.time + ' Uhr',
      Auftrag: task.jobNumber,
      Status: 'Abwesend',
      Einsatz: CALENDAR_DISPATCH_STATE_LABELS[task.dispatchState],
    };
  if (task.sourceType === 'ki_approval')
    return {
      Entfällt: task.diff?.alt,
      Neu: task.diff?.neu,
      'Bestätigung bis': formatBerlinDateTime(task.expiresAt),
    };
  if (task.sourceType === 'field_sync_refusal') return { Grund: task.reason };
  if (task.sourceType === 'dispatch_acknowledgement')
    return {
      Termin: task.startAt
        ? formatBerlinDateTime(task.startAt)
        : task.startDate
          ? formatGermanDate(task.startDate)
          : 'Ohne festen Termin',
      Status: 'Bestätigung ausstehend',
    };
  if (task.sourceType === 'dispatch_challenge_open') return { Grund: task.reason };
  return groupedFacts(task, number, businessDate);
}

function groupedFacts(
  task: AttentionApprovalTask | AttentionClientTask | AttentionWorkTask,
  number: string | null,
  businessDate?: string,
): Facts {
  switch (task.sourceType) {
    case 'vacation_request_approval': {
      const first = dateLabel(task.startDate, businessDate);
      const range =
        task.startDate === task.endDate ? first : first + ' bis ' + dateLabel(task.endDate, businessDate);
      return { Zeitraum: range + (task.dayPortion === 'half_day' ? ' (halbtags)' : '') };
    }
    case 'client_request_callback_overdue':
      return {
        Anfrage: number,
        'Rückruf bis': formatBerlinDateTime(task.callbackDueAt),
        Dringlichkeit: REQUEST_URGENCY_LABELS[task.urgency],
        Zuständig:
          task.ownerName === null
            ? 'Nicht zugewiesen'
            : task.ownerUnavailable
              ? task.ownerName + ' (nicht mehr verfügbar)'
              : task.assignedToMe
                ? 'Mir zugewiesen'
                : task.ownerName,
      };
    case 'client_request_open':
      return {
        Anfrage: number,
        Status: REQUEST_STATUS_LABELS[task.status],
        Dringlichkeit: REQUEST_URGENCY_LABELS[task.urgency],
        Zuständig: task.assignedToMe ? 'Mir zugewiesen' : (task.assigneeName ?? 'Nicht zugewiesen'),
      };
    case 'work_handover_review':
      return {
        [task.targetType === 'project' ? 'Projekt' : 'Auftrag']: number,
        Status:
          task.packageState === 'reopened'
            ? 'Erneute Freigabe erforderlich'
            : task.packageState === 'draft'
              ? 'Entwurf prüfen und freigeben'
              : 'Übergabepaket vorbereiten',
      };
    case 'time_session_approval':
      return { Datum: formatGermanDate(task.date), Uhrzeit: task.time, Auftrag: task.jobTitle };
    case 'time_change_request_approval':
      return {
        Antrag: task.requestType === 'delete' ? 'Löschung eines Zeiteintrags' : 'Änderung eines Zeiteintrags',
      };
    case 'time_correction_approval':
      return { Korrektur: task.correctionLabel };
    case 'work_blocker_review':
      return {
        Art: task.blockerKind === 'parking' ? 'Parkplatz' : 'Blocker',
        Wiedervorlage: formatGermanDate(task.nextReviewDate),
        Zuständig: task.responsibleName,
      };
    case 'work_artifact_review':
    case 'work_artifact_correction':
      return {
        Bezug: task.targetLabel,
        Art: WORK_ARTIFACT_KIND_LABELS[task.artifactKind],
        Version: String(task.revisionNumber),
        Status: task.sourceType === 'work_artifact_review' ? 'Prüfung ausstehend' : 'Korrektur erforderlich',
      };
    case 'work_defect_due':
      return { Bezug: task.targetLabel, 'Fällig am': formatGermanDate(task.dueDate) };
    case 'client_follow_up':
      return {
        Kunde: task.clientName,
        Fällig: formatBerlinDateTime(task.dueAt),
        Zuständig: task.ownerUnavailable ? task.ownerName + ' (nicht mehr verfügbar)' : null,
      };
  }
}
