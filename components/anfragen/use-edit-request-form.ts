'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';

import { useBanner } from '@/components/ui/banner';
import { useServerAction } from '@/hooks/use-server-action';
import { describeFailure } from '@werkflow/copy/action-messages';
import { formatBerlinDateTimeInput } from '@werkflow/domain/berlin';
import { updateClientRequest } from '@/lib/requests/actions';
import { editRequestInput } from '@/lib/requests/edit';
import type { ClientRequest, RequestCategory, RequestSource, RequestUrgency } from '@/lib/requests/types';
import { focusFirstInvalidField } from '@/lib/ui/field-validation';
import {
  checkRequestFields,
  INVALID_RECEIVED_AT_MESSAGE,
  REQUEST_EQUIPMENT_ERROR_MESSAGES,
  SUMMARY_REQUIRED_MESSAGE,
} from './use-create-request-form';

const ERROR_MESSAGES = {
  not_authorized: 'Du bist nicht berechtigt, Anfragen zu bearbeiten.',
  request_not_found: 'Die Anfrage wurde nicht gefunden.',
  request_not_editable:
    'Diese Anfrage kann nicht mehr bearbeitet werden (bereits umgewandelt oder geschlossen).',
  summary_required: SUMMARY_REQUIRED_MESSAGE,
  request_number_taken: 'Diese Anfragenummer ist bereits vergeben.',
  invalid_received_at: INVALID_RECEIVED_AT_MESSAGE,
  update_failed: 'Die Änderungen konnten nicht gespeichert werden.',
  stale_request:
    'Die Anfrage hat sich inzwischen geändert. Kopiere deine Änderungen und öffne die Anfrage erneut.',
  ...REQUEST_EQUIPMENT_ERROR_MESSAGES,
} satisfies Record<string, string>;

export interface EditRequestForm {
  opening: ClientRequest;
  summary: string;
  setSummary: (summary: string) => void;
  details: string;
  setDetails: (details: string) => void;
  requestNumber: string;
  handleRequestNumberChange: (requestNumber: string) => void;
  callerName: string;
  setCallerName: (callerName: string) => void;
  callerPhone: string;
  setCallerPhone: (callerPhone: string) => void;
  callerEmail: string;
  setCallerEmail: (callerEmail: string) => void;
  callerAddress: string;
  setCallerAddress: (callerAddress: string) => void;
  category: RequestCategory;
  setCategory: (category: RequestCategory) => void;
  urgency: RequestUrgency;
  setUrgency: (urgency: RequestUrgency) => void;
  source: RequestSource;
  setSource: (source: RequestSource) => void;
  receivedAt: string;
  setReceivedAt: (receivedAt: string) => void;
  /** „Rückruf bis“ as `YYYY-MM-DDTHH:mm` in Berlin time; empty without a promise. */
  callbackDueAt: string;
  setCallbackDueAt: (callbackDueAt: string) => void;
  equipmentId: string;
  setEquipmentId: (equipmentId: string) => void;
  assignedTo: string;
  setAssignedTo: (assignedTo: string) => void;
  isLoading: boolean;
  summaryError: string | null;
  receivedAtError: string | null;
  callbackDueAtError: string | null;
  formError: string | null;
  handleSubmit: (event: React.FormEvent) => Promise<void>;
}

/** The fields the edit dialog changes, with their setters. */
type EditableRequestFields = Omit<
  EditRequestForm,
  | 'opening'
  | 'isLoading'
  | 'summaryError'
  | 'receivedAtError'
  | 'callbackDueAtError'
  | 'formError'
  | 'handleSubmit'
>;

function callbackInput(request: ClientRequest): string {
  return request.callbackDueAt ? formatBerlinDateTimeInput(request.callbackDueAt) : '';
}

/** The edit fields, starting from the request; `prefill` refills them from it. */
function useEditableRequestFields(request: ClientRequest): {
  fields: EditableRequestFields;
  prefill: () => void;
} {
  const [summary, setSummary] = useState(request.summary);
  const [details, setDetails] = useState(request.details ?? '');
  const [requestNumber, setRequestNumber] = useState(request.requestNumber ?? '');
  const [callerName, setCallerName] = useState(request.callerName ?? '');
  const [callerPhone, setCallerPhone] = useState(request.callerPhone ?? '');
  const [callerEmail, setCallerEmail] = useState(request.callerEmail ?? '');
  const [callerAddress, setCallerAddress] = useState(request.callerAddress ?? '');
  const [category, setCategory] = useState<RequestCategory>(request.category);
  const [urgency, setUrgency] = useState<RequestUrgency>(request.urgency);
  const [source, setSource] = useState<RequestSource>(request.source);
  const [receivedAt, setReceivedAt] = useState(formatBerlinDateTimeInput(request.receivedAt));
  const [callbackDueAt, setCallbackDueAt] = useState(callbackInput(request));
  const [equipmentId, setEquipmentId] = useState(request.equipmentId ?? '');
  const [assignedTo, setAssignedTo] = useState(request.assignedTo ?? '');

  const prefill = () => {
    setSummary(request.summary);
    setDetails(request.details ?? '');
    setRequestNumber(request.requestNumber ?? '');
    setCallerName(request.callerName ?? '');
    setCallerPhone(request.callerPhone ?? '');
    setCallerEmail(request.callerEmail ?? '');
    setCallerAddress(request.callerAddress ?? '');
    setCategory(request.category);
    setUrgency(request.urgency);
    setSource(request.source);
    setReceivedAt(formatBerlinDateTimeInput(request.receivedAt));
    setCallbackDueAt(callbackInput(request));
    setEquipmentId(request.equipmentId ?? '');
    setAssignedTo(request.assignedTo ?? '');
  };

  return {
    fields: {
      summary,
      setSummary,
      details,
      setDetails,
      requestNumber,
      handleRequestNumberChange: setRequestNumber,
      callerName,
      setCallerName,
      callerPhone,
      setCallerPhone,
      callerEmail,
      setCallerEmail,
      callerAddress,
      setCallerAddress,
      category,
      setCategory,
      urgency,
      setUrgency,
      source,
      setSource,
      receivedAt,
      setReceivedAt,
      callbackDueAt,
      setCallbackDueAt,
      equipmentId,
      setEquipmentId,
      assignedTo,
      setAssignedTo,
    },
    prefill,
  };
}

/** Form state of the edit dialog: prefill on open, validation and save. */
export function useEditRequestForm({
  request,
  open,
  onOpenChange,
  onSaved,
}: {
  request: ClientRequest;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSaved: () => void;
}): EditRequestForm {
  const router = useRouter();
  const { showBanner } = useBanner();
  const { fields, prefill } = useEditableRequestFields(request);
  const { run: runUpdate, isPending: isLoading } = useServerAction(updateClientRequest);
  const [error, setError] = useState<string | null>(null);
  const [attempted, setAttempted] = useState(false);

  // The draft and its originals belong to one opening, even across route refreshes.
  const [opening, setOpening] = useState<ClientRequest | null>(null);
  if (open && opening?.id !== request.id) {
    setOpening(request);
    prefill();
    setError(null);
    setAttempted(false);
  } else if (!open && opening) {
    setOpening(null);
  }

  const checks = checkRequestFields({
    idPrefix: 'edit-request',
    summary: fields.summary,
    receivedAt: fields.receivedAt,
    callbackDueAt: fields.callbackDueAt,
    attempted,
    error,
  });

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setAttempted(true);
    setError(null);
    if (focusFirstInvalidField(checks.errors)) return;

    try {
      if (!opening) return;
      const input = editRequestInput(opening, fields, checks);
      if (!input) return onOpenChange(false);
      const result = await runUpdate(opening.id, input);
      if (!result.success) {
        if (result.error === 'no_changes') return onOpenChange(false);
        if (result.error === 'stale_request') router.refresh();
        setError(describeFailure(result.error, ERROR_MESSAGES, 'Unbekannter Fehler'));
        return;
      }

      onOpenChange(false);
      onSaved();
      showBanner({ variant: 'success', message: 'Änderungen gespeichert.' });
      router.refresh();
    } catch {
      setError('Ein unerwarteter Fehler ist aufgetreten.');
    }
  };

  return {
    ...fields,
    opening: opening ?? request,
    isLoading,
    summaryError: checks.summaryError,
    receivedAtError: checks.receivedAtError,
    callbackDueAtError: checks.callbackDueAtError,
    formError: checks.formError,
    handleSubmit,
  };
}
