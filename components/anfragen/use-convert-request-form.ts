'use client';

import { useRef, useState } from 'react';

import { useBanner } from '@/components/ui/banner';
import { usePendingTask } from '@/hooks/use-server-action';
import { useSuggestedRecordNumber } from '@/hooks/use-suggested-record-number';
import { ANSWER_LOST, describeFailure } from '@werkflow/copy/action-messages';
import { convertRequestToJob, convertRequestToProject } from '@/lib/requests/actions';
import { convertRequestToOffer } from '@/lib/requests/offer-conversion-actions';
import { requestUrgencyToJobPriority, type ClientRequest } from '@/lib/requests/types';
import type { JobPriority } from '@/lib/jobs/types';
import type { AssignmentApproval, AssignmentEvaluation } from '@/lib/qualifications/types';
import { focusFirstInvalidField } from '@/lib/ui/field-validation';
import { useAttemptKey } from './use-attempt-key';

const ERROR_MESSAGES = {
  not_authorized: 'Du bist nicht berechtigt, Anfragen umzuwandeln.',
  request_not_found: 'Die Anfrage wurde nicht gefunden.',
  already_converted: 'Diese Anfrage wurde bereits umgewandelt.',
  client_required: 'Bitte wähle einen Kunden aus oder lege ihn an.',
  client_archived: 'Der Kunde ist archiviert. Hole ihn zuerst aus dem Archiv zurück.',
  site_not_found: 'Der Einsatzort gehört nicht mehr zu diesem Kunden.',
  request_changed: 'Der Kunde der Anfrage hat sich gerade geändert. Prüfe die Angaben und wandle erneut um.',
  contact_not_found: 'Der Ansprechpartner gehört nicht mehr zu diesem Kunden.',
  job_number_required: 'Bitte gib eine Auftragsnummer ein.',
  job_number_taken: 'Diese Auftragsnummer ist bereits vergeben.',
  project_number_taken: 'Diese Projektnummer ist bereits vergeben.',
  title_or_description_required: 'Bitte gib einen Titel ein.',
  title_required: 'Bitte gib einen Titel ein.',
  name_required: 'Bitte gib einen Projektnamen ein.',
  create_failed: 'Die Umwandlung ist fehlgeschlagen.',
  work_template_version_unavailable: 'Die gewählte Arbeitsvorlage ist nicht mehr verfügbar.',
  work_template_reference_unavailable: 'Die Arbeitsvorlage verweist auf nicht mehr aktive Stammdaten.',
  template_apply_failed: 'Die Arbeitsvorlage konnte nicht übernommen werden.',
} satisfies Record<string, string>;

// An offer is for the request's customer, so its client_required asks to assign one to the request.
// An offer title's limit (offers_title_check); a long request summary is shortened before the conversion.
const OFFER_TITLE_LIMIT = 200;
const OFFER_TITLE_TOO_LONG = `Der Titel eines Angebots hat höchstens ${OFFER_TITLE_LIMIT} Zeichen. Kürze ihn bitte.`;

const OFFER_CLIENT_REQUIRED =
  'Ordne der Anfrage zuerst einen Kunden zu, dann kannst du ein Angebot daraus machen.';

export type ConversionTarget = 'job' | 'project' | 'offer';

type ConversionFieldId = 'convert-title' | 'convert-number' | 'convert-client';

// The server refusals that name a field show on that field.
const FIELD_SERVER_MESSAGES: Record<ConversionFieldId, readonly string[]> = {
  'convert-title': [
    ERROR_MESSAGES.title_or_description_required,
    ERROR_MESSAGES.title_required,
    ERROR_MESSAGES.name_required,
  ],
  'convert-number': [
    ERROR_MESSAGES.job_number_required,
    ERROR_MESSAGES.job_number_taken,
    ERROR_MESSAGES.project_number_taken,
  ],
  'convert-client': [ERROR_MESSAGES.client_required, ERROR_MESSAGES.client_archived],
};

/** The dialog's field checks in visual order, keyed by control id. */
function conversionFieldErrors(
  target: ConversionTarget,
  title: string,
  number: string,
  clientId: string,
): Record<ConversionFieldId, string | undefined> {
  const titleMessage =
    target === 'project' ? ERROR_MESSAGES.name_required : ERROR_MESSAGES.title_or_description_required;
  const titleTooLong = target === 'offer' && title.trim().length > OFFER_TITLE_LIMIT;
  return {
    // An offer's customer is the request's, no input of the dialog: its absence shows above the actions.
    'convert-client': clientId || target === 'offer' ? undefined : ERROR_MESSAGES.client_required,
    'convert-number': target === 'job' && !number.trim() ? ERROR_MESSAGES.job_number_required : undefined,
    'convert-title': !title.trim() ? titleMessage : titleTooLong ? OFFER_TITLE_TOO_LONG : undefined,
  };
}

/** A field's message: its own check after a submit attempt, else a server refusal that names it. */
function conversionFieldError(
  id: ConversionFieldId,
  fieldErrors: Record<ConversionFieldId, string | undefined>,
  attempted: boolean,
  error: string | null,
): string | null {
  const ownMessage = attempted ? fieldErrors[id] : undefined;
  if (ownMessage) return ownMessage;
  return error !== null && FIELD_SERVER_MESSAGES[id].includes(error) ? error : null;
}

/** Each field's message and the submit-level message. */
function conversionErrors(
  fieldErrors: Record<ConversionFieldId, string | undefined>,
  attempted: boolean,
  error: string | null,
): Pick<ConvertRequestForm, 'titleError' | 'numberError' | 'clientError' | 'formError'> {
  const titleError = conversionFieldError('convert-title', fieldErrors, attempted, error);
  const numberError = conversionFieldError('convert-number', fieldErrors, attempted, error);
  const clientError = conversionFieldError('convert-client', fieldErrors, attempted, error);
  // A server refusal shows once: on the field it names, else above the actions.
  const formError = [titleError, numberError, clientError].includes(error) ? null : error;
  return { titleError, numberError, clientError, formError };
}

export interface ConvertRequestForm {
  target: ConversionTarget;
  setTarget: (target: ConversionTarget) => void;
  title: string;
  setTitle: (title: string) => void;
  description: string;
  setDescription: (description: string) => void;
  number: string;
  setNumber: (number: string) => void;
  clientId: string;
  setClientId: (clientId: string) => void;
  siteId: string;
  setSiteId: (siteId: string) => void;
  contactId: string;
  setContactId: (contactId: string) => void;
  priority: JobPriority;
  setPriority: (priority: JobPriority) => void;
  plannedDate: string;
  setPlannedDate: (plannedDate: string) => void;
  plannedTime: string;
  setPlannedTime: (plannedTime: string) => void;
  location: string;
  setLocation: (location: string) => void;
  templateVersionId: string;
  setTemplateVersionId: (templateVersionId: string) => void;
  qualificationWarning: AssignmentEvaluation | null;
  setQualificationWarning: (evaluation: AssignmentEvaluation | null) => void;
  isLoading: boolean;
  titleError: string | null;
  numberError: string | null;
  clientError: string | null;
  formError: string | null;
  submitConversion: (approval?: AssignmentApproval) => Promise<void>;
  handleSubmit: (event: React.FormEvent) => Promise<void>;
}

/**
 * The number field, prefilled with the next free job or project number while
 * the dialog is open. After `keepNumber` no suggestion changes it until
 * `takeSuggestions` or the next attempt: a repeated press sends what the first one sent.
 */
function useSuggestedConversionNumber(
  open: boolean,
  target: ConversionTarget,
  attemptKey: string,
): {
  number: string;
  setNumber: (number: string) => void;
  keepNumber: () => void;
  takeSuggestions: () => void;
} {
  const [number, setNumber] = useState('');
  const lastSuggestedNumberRef = useRef('');
  const keptForAttemptRef = useRef<string | null>(null);
  // Each opening starts empty, so the fresh suggestion fills the field like the
  // other fields reset; a target switch while open keeps a number the user typed.
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setNumber('');
  }

  // Apply the suggestion only when the field is empty or still holds a
  // previous suggestion — never overwrite a number the user typed.
  // An offer takes its number when it is created, so the dialog suggests none.
  useSuggestedRecordNumber(
    target === 'job' ? 'next-job-number' : 'next-project-number',
    open && target !== 'offer',
    (suggestion) => {
      if (keptForAttemptRef.current === attemptKey) return;
      setNumber((current) => {
        if (current && current !== lastSuggestedNumberRef.current) {
          return current;
        }
        lastSuggestedNumberRef.current = suggestion;
        return suggestion;
      });
    },
  );

  return {
    number,
    setNumber,
    // Sets the number again as it was rendered, over a suggestion React has queued but not yet shown.
    keepNumber: () => {
      keptForAttemptRef.current = attemptKey;
      setNumber(number);
    },
    takeSuggestions: () => {
      keptForAttemptRef.current = null;
    },
  };
}

/** The editable conversion fields; the number lives in useSuggestedConversionNumber. */
type ConversionFields = Pick<
  ConvertRequestForm,
  | 'title'
  | 'setTitle'
  | 'description'
  | 'setDescription'
  | 'clientId'
  | 'setClientId'
  | 'siteId'
  | 'setSiteId'
  | 'contactId'
  | 'setContactId'
  | 'priority'
  | 'setPriority'
  | 'plannedDate'
  | 'setPlannedDate'
  | 'plannedTime'
  | 'setPlannedTime'
  | 'location'
  | 'setLocation'
  | 'templateVersionId'
  | 'setTemplateVersionId'
>;

/**
 * The conversion fields, starting from the request; `prefill` refills them
 * from it. „Ort“ starts with the request's work site, else the captured address.
 */
function useConversionFields(
  request: ClientRequest,
  requestSiteAddress: string | null,
): { fields: ConversionFields; prefill: () => void } {
  const requestLocation = requestSiteAddress ?? request.callerAddress ?? '';
  const [title, setTitle] = useState(request.summary);
  const [description, setDescription] = useState(request.details ?? '');
  const [clientId, setClientId] = useState(request.clientId ?? '');
  const [siteId, setSiteId] = useState(request.siteId ?? '');
  const [contactId, setContactId] = useState(request.contactId ?? '');
  const [priority, setPriority] = useState<JobPriority>(requestUrgencyToJobPriority(request.urgency));
  const [plannedDate, setPlannedDate] = useState('');
  const [plannedTime, setPlannedTime] = useState('');
  const [location, setLocation] = useState(requestLocation);
  const [templateVersionId, setTemplateVersionId] = useState('');

  const prefill = () => {
    setTitle(request.summary);
    setDescription(request.details ?? '');
    setClientId(request.clientId ?? '');
    setSiteId(request.siteId ?? '');
    setContactId(request.contactId ?? '');
    setPriority(requestUrgencyToJobPriority(request.urgency));
    setPlannedDate('');
    setPlannedTime('');
    setLocation(requestLocation);
    setTemplateVersionId('');
  };

  return {
    fields: {
      title,
      setTitle,
      description,
      setDescription,
      clientId,
      setClientId,
      siteId,
      setSiteId,
      contactId,
      setContactId,
      priority,
      setPriority,
      plannedDate,
      setPlannedDate,
      plannedTime,
      setPlannedTime,
      location,
      setLocation,
      templateVersionId,
      setTemplateVersionId,
    },
    prefill,
  };
}

type ConversionOutcome =
  | { kind: 'converted'; message: string }
  | { kind: 'qualification_warning'; evaluation: AssignmentEvaluation }
  | { kind: 'failed'; error: string };

/** Sends the conversion under the opening's attempt key to the job, project or offer action and names its outcome. */
async function convertRequest(
  requestId: string,
  target: ConversionTarget,
  fields: ConversionFields & { number: string },
  approval: AssignmentApproval | undefined,
  attemptKey: string,
): Promise<ConversionOutcome> {
  const { title, description, clientId, siteId, contactId, number } = fields;
  if (target === 'offer') {
    const result = await convertRequestToOffer(
      requestId,
      { clientId, title: title.trim(), ...(siteId ? { siteId } : {}), ...(contactId ? { contactId } : {}) },
      attemptKey,
    );
    if (!result.success) {
      if (result.error === 'client_required') return { kind: 'failed', error: OFFER_CLIENT_REQUIRED };
      return { kind: 'failed', error: describeFailure(result.error, ERROR_MESSAGES, 'Unbekannter Fehler') };
    }
    return { kind: 'converted', message: `Anfrage wurde in Angebot ${result.offerNumber} umgewandelt.` };
  }
  if (target === 'job') {
    const { priority, plannedDate, plannedTime, location, templateVersionId } = fields;
    const result = await convertRequestToJob(
      requestId,
      {
        title: title.trim(),
        ...(description.trim() ? { description: description.trim() } : {}),
        clientId,
        ...(siteId ? { siteId } : {}),
        ...(contactId ? { contactId } : {}),
        jobNumber: number.trim(),
        priority,
        ...(plannedDate ? { plannedDate } : {}),
        // The time field hides without a date; an undated job carries no time.
        ...(plannedDate && plannedTime ? { plannedTime } : {}),
        ...(location.trim() ? { location: location.trim() } : {}),
        ...(templateVersionId ? { templateVersionId } : {}),
        assignmentApproval: approval ?? null,
      },
      attemptKey,
    );
    if (!result.success) {
      if (
        (result.error === 'qualification_warning' || result.error === 'stale_evaluation') &&
        'evaluation' in result
      ) {
        return { kind: 'qualification_warning', evaluation: result.evaluation };
      }
      return { kind: 'failed', error: describeFailure(result.error, ERROR_MESSAGES, 'Unbekannter Fehler') };
    }
    return { kind: 'converted', message: 'Anfrage wurde in einen Auftrag umgewandelt.' };
  }
  const { templateVersionId } = fields;
  const result = await convertRequestToProject(
    requestId,
    {
      name: title.trim(),
      ...(description.trim() ? { description: description.trim() } : {}),
      clientId,
      ...(siteId ? { siteId } : {}),
      ...(contactId ? { contactId } : {}),
      ...(number.trim() ? { projectNumber: number.trim() } : {}),
      ...(templateVersionId ? { templateVersionId } : {}),
    },
    attemptKey,
  );
  if (!result.success) {
    return { kind: 'failed', error: describeFailure(result.error, ERROR_MESSAGES, 'Unbekannter Fehler') };
  }
  return { kind: 'converted', message: 'Anfrage wurde in ein Projekt umgewandelt.' };
}

/** The conversion target. A template belongs to one target kind, so switching the target clears it. */
function useConversionTarget(
  fields: ConversionFields,
  request: ClientRequest,
): { target: ConversionTarget; changeTarget: (target: ConversionTarget) => void } {
  const [target, setTarget] = useState<ConversionTarget>('job');
  // An offer goes to the request's customer as it is now, with its site and
  // contact: after a switch from work, and after a refresh that changed the
  // customer while the dialog is open. Set during render, never in an effect.
  if (target === 'offer' && fields.clientId !== (request.clientId ?? '')) {
    fields.setClientId(request.clientId ?? '');
    fields.setSiteId(request.siteId ?? '');
    fields.setContactId(request.contactId ?? '');
  }
  const changeTarget = (nextTarget: ConversionTarget) => {
    if (nextTarget === target) return;
    setTarget(nextTarget);
    fields.setTemplateVersionId('');
  };
  return { target, changeTarget };
}

/**
 * Runs `start` each time the dialog opens, during render and never in an
 * effect. Keyed on open and the request's id only: Realtime refreshes replace
 * the request object with equal content, and a refill would wipe the user's
 * in-dialog edits.
 */
function useEachOpening(open: boolean, requestId: string, start: () => void): void {
  const [startedFor, setStartedFor] = useState({ open: false, requestId });
  if (open === startedFor.open && requestId === startedFor.requestId) return;
  setStartedFor({ open, requestId });
  if (open) start();
}

/** Form state of the conversion dialog: prefill, number suggestion, validation and submit. */
export function useConvertRequestForm({
  request,
  requestSiteAddress,
  open,
  onOpenChange,
  onSaved,
}: {
  request: ClientRequest;
  requestSiteAddress: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSaved: () => void;
}): ConvertRequestForm {
  const { showBanner } = useBanner();
  const { fields, prefill } = useConversionFields(request, requestSiteAddress);
  const { target, changeTarget } = useConversionTarget(fields, request);
  const [qualificationWarning, setQualificationWarning] = useState<AssignmentEvaluation | null>(null);
  const { run: runConvert, isPending: isLoading } = usePendingTask();
  const [error, setError] = useState<string | null>(null);
  const [attempted, setAttempted] = useState(false);
  // One conversion per opening: an unchanged retry after a lost answer returns its work, a changed one is refused.
  const { attemptKey, renewAttemptKey } = useAttemptKey();

  useEachOpening(open, request.id, () => {
    prefill();
    setError(null);
    setAttempted(false);
    renewAttemptKey();
  });

  const numberField = useSuggestedConversionNumber(open, target, attemptKey);
  const { number, setNumber } = numberField;

  const fieldErrors = conversionFieldErrors(target, fields.title, number, fields.clientId);

  const submitConversion = async (approval?: AssignmentApproval) => {
    setError(null);
    // Close the warning first: it would otherwise stay open over a failure
    // message, and over the closed form after a success.
    setQualificationWarning(null);

    setAttempted(true);
    if (focusFirstInvalidField(fieldErrors)) return;
    numberField.keepNumber();

    await runConvert(async () => {
      try {
        const outcome = await convertRequest(request.id, target, { ...fields, number }, approval, attemptKey);
        if (outcome.kind === 'qualification_warning') {
          setQualificationWarning(outcome.evaluation);
          return;
        }
        if (outcome.kind === 'failed') {
          setError(outcome.error);
          return;
        }
        onOpenChange(false);
        onSaved();
        showBanner({ variant: 'success', message: outcome.message });
      } catch {
        setError(ANSWER_LOST);
      }
    });
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    await submitConversion();
  };

  return {
    ...fields,
    target,
    // The message belongs to the target whose save failed.
    setTarget: (nextTarget) => {
      if (nextTarget !== target) {
        setError(null);
        numberField.takeSuggestions();
      }
      changeTarget(nextTarget);
    },
    number,
    setNumber,
    qualificationWarning,
    setQualificationWarning,
    isLoading,
    ...conversionErrors(fieldErrors, attempted, error),
    submitConversion,
    handleSubmit,
  };
}
