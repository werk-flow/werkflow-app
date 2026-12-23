'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Plus } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { DialogLayout } from '@/components/shared/dialog-layout';
import { useBanner } from '@/components/ui/banner';
import { createOptimisticChannel } from '@/hooks/use-optimistic-channel';
import { useServerAction } from '@/hooks/use-server-action';
import { describeFailure } from '@werkflow/copy/action-messages';
import { createClient, type CreateClientInput } from '@/lib/clients/actions';
import type { ClientMatchList } from '@/lib/clients/types';
import type { Client, CreateClientResult } from '@/lib/jobs/types';
import { invoiceEmailError } from '@/lib/clients/invoice-delivery';
import { focusFirstInvalidField } from '@/lib/ui/field-validation';
import { ClientDuplicateMatches } from './client-duplicate-matches';
import { clientFormSections, CUSTOMER_NUMBER_TAKEN, type ClientFormValues } from './client-form-fields';

const ERROR_MESSAGES: Record<string, string> = {
  not_authorized: 'Du bist nicht berechtigt, Kunden zu verwalten.',
  customer_number_taken: CUSTOMER_NUMBER_TAKEN,
  name_required: 'Bitte gib einen Namen ein.',
  create_failed: 'Fehler beim Erstellen des Kunden.',
  load_failed: 'Die Prüfung auf vorhandene Kunden ist fehlgeschlagen. Bitte versuche es erneut.',
};

function describeCreateFailure(error: string): string {
  return describeFailure(error, ERROR_MESSAGES, 'Unbekannter Fehler');
}

/**
 * The customer list (`KundenContent`) subscribes here: the page header mounts
 * this dialog outside the list's Suspense boundary, so the optimistic row
 * travels over a channel instead of a callback.
 */
export const clientCreations = createOptimisticChannel<Client>();

function draftClient(tempId: string, input: CreateClientInput): Client {
  const now = new Date().toISOString();
  return {
    id: tempId,
    organizationId: '',
    name: input.name,
    clientType: input.clientType,
    customerNumber: input.customerNumber ?? null,
    email: input.email ?? null,
    invoiceEmail: input.invoiceEmail ?? null,
    invoiceDelivery: input.invoiceDelivery ?? 'email',
    phone: input.phone ?? null,
    address: input.address ?? null,
    notes: input.notes ?? null,
    createdAt: now,
    updatedAt: now,
  };
}

function createClientInput(values: ClientFormValues): CreateClientInput {
  const { name, clientType, email, phone, address, notes, invoiceEmail, invoiceDelivery } = values;
  return {
    name: name.trim(),
    clientType,
    ...(values.customerNumber.trim() ? { customerNumber: values.customerNumber.trim() } : {}),
    ...(invoiceEmail.trim() ? { invoiceEmail: invoiceEmail.trim() } : {}),
    ...(invoiceDelivery === 'post' ? { invoiceDelivery } : {}),
    ...(email.trim() ? { email: email.trim() } : {}),
    ...(phone.trim() ? { phone: phone.trim() } : {}),
    ...(address.trim() ? { address: address.trim() } : {}),
    ...(notes.trim() ? { notes: notes.trim() } : {}),
  };
}

/**
 * List page, confirmed despite matches: the dialog has closed and the list
 * shows the draft as a pending row; the server's answer commits or rolls it
 * back (feedback canon).
 */
async function settleClientCreation(
  tempId: string,
  input: CreateClientInput,
  showBanner: ReturnType<typeof useBanner>['showBanner'],
): Promise<void> {
  const result = await createClient(input, true).catch(() => null);
  if (!result || !result.success) {
    const reason = describeCreateFailure(result?.error ?? 'unexpected_error');
    clientCreations.publish({
      kind: 'revert',
      tempId,
      revertMessage: `Kunde „${input.name}“ konnte nicht angelegt werden: ${reason}`,
      show: (message) => showBanner({ variant: 'error', message }),
    });
    return;
  }
  clientCreations.publish({ kind: 'commit', tempId, confirmed: result.client });
  showBanner({ variant: 'success', message: 'Kunde erfolgreich erstellt!' });
  // No router.refresh(): createClient revalidates nothing, so the list page
  // renders no route for this save. The list's post-save read and the route
  // snapshot effect reconcile the confirmed row.
}

interface CreateClientDialogProps {
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  onClientCreated?: (client: Client) => void;
}

const EMPTY_DRAFT: ClientFormValues = {
  name: '',
  customerNumber: '',
  clientType: 'privat',
  email: '',
  phone: '',
  address: '',
  notes: '',
  invoiceEmail: '',
  invoiceDelivery: 'email',
};

function useClientDraft() {
  const [values, setValues] = useState(EMPTY_DRAFT);
  const [duplicates, setDuplicates] = useState<ClientMatchList | null>(null);
  const change = <Key extends keyof ClientFormValues>(key: Key, value: ClientFormValues[Key]) => {
    setValues((draft) => ({ ...draft, [key]: value }));
    if (key === 'name' || key === 'customerNumber' || key === 'phone' || key === 'email' || key === 'address')
      setDuplicates(null);
  };
  const resetDraft = () => {
    setValues(EMPTY_DRAFT);
    setDuplicates(null);
  };
  return { values, change, duplicates, setDuplicates, resetDraft };
}

/** The create form's state and its submit; `setOpen` closes the dialog. */
function useCreateClientForm(
  setOpen: (open: boolean) => void,
  onClientCreated: ((client: Client) => void) | undefined,
) {
  const { values, change, duplicates, setDuplicates, resetDraft } = useClientDraft();
  const { run: runCreate, isPending: isLoading } = useServerAction(createClient);
  const [error, setError] = useState<string | null>(null);
  const [hasAttemptedSubmit, setHasAttemptedSubmit] = useState(false);
  const router = useRouter();
  const { showBanner } = useBanner();

  const nameError = values.name.trim() ? undefined : ERROR_MESSAGES.name_required;
  const deliveryError = invoiceEmailError(values.invoiceEmail);
  const handleSubmit = async () => {
    setHasAttemptedSubmit(true);
    setError(null);
    if (
      focusFirstInvalidField({
        'client-name': nameError,
        'client-invoice-email': deliveryError,
      })
    )
      return;

    const input = createClientInput(values);
    const createDespiteMatches = duplicates !== null;

    if (onClientCreated || !createDespiteMatches) {
      // The first press learns whether the draft matches existing customers,
      // and select-with-create needs the confirmed record to select it, so
      // the button spins until the server answers.
      let result: CreateClientResult;
      try {
        result = await runCreate(input, createDespiteMatches);
      } catch {
        setError('Ein unerwarteter Fehler ist aufgetreten.');
        return;
      }
      if (!result.success) {
        if ('matches' in result) setDuplicates({ matches: result.matches, moreMatches: result.moreMatches });
        else setError(describeCreateFailure(result.error));
        return;
      }
      if (onClientCreated) onClientCreated(result.client);
      else {
        // The list adds the confirmed row; its post-save read reconciles it.
        const tempId = crypto.randomUUID();
        clientCreations.publish({ kind: 'insert', tempId, draft: result.client });
        clientCreations.publish({ kind: 'commit', tempId, confirmed: result.client });
      }
      resetForm();
      setOpen(false);
      showBanner({ variant: 'success', message: 'Kunde erfolgreich erstellt!' });
      if (onClientCreated) router.refresh();
      return;
    }

    // List page, confirmed despite matches: the dialog closes at once and the
    // list shows the draft as a pending row until the server confirms.
    const tempId = crypto.randomUUID();
    clientCreations.publish({ kind: 'insert', tempId, draft: draftClient(tempId, input) });
    resetForm();
    setOpen(false);
    await settleClientCreation(tempId, input, showBanner);
  };

  const resetForm = () => {
    resetDraft();
    setError(null);
    setHasAttemptedSubmit(false);
  };

  return {
    sections: clientFormSections({
      idPrefix: 'client',
      values,
      change,
      disabled: isLoading,
      nameError: hasAttemptedSubmit ? nameError : undefined,
      invoiceEmailError: hasAttemptedSubmit ? deliveryError : undefined,
    }),
    duplicates,
    isLoading,
    error,
    handleSubmit,
    resetForm,
  };
}

const ADD_CUSTOMER = 'Kunde hinzufügen';

export function CreateClientDialog({
  open: controlledOpen,
  onOpenChange: controlledOnOpenChange,
  onClientCreated,
}: CreateClientDialogProps) {
  const [internalOpen, setInternalOpen] = useState(false);
  const isControlled = controlledOpen !== undefined;
  const open = isControlled ? controlledOpen : internalOpen;
  const setOpen = isControlled ? (v: boolean) => controlledOnOpenChange?.(v) : setInternalOpen;

  const form = useCreateClientForm(setOpen, onClientCreated);
  return (
    <>
      {!isControlled && (
        <Button aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)}>
          <Plus className="size-4" />
          <span className="sr-only sm:not-sr-only">{ADD_CUSTOMER}</span>
          <span className="sm:hidden" aria-hidden="true">
            Hinzufügen
          </span>
        </Button>
      )}
      <DialogLayout
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          if (!next) form.resetForm();
        }}
        title="Neuen Kunden anlegen"
        description="Erstelle einen neuen Kunden für deine Organisation."
        size="form"
        state={{
          kind: 'form',
          form: {
            kind: 'ready',
            sections: form.sections,
            onSubmit: form.handleSubmit,
            feedback: form.duplicates && <ClientDuplicateMatches matches={form.duplicates} />,
            error: form.error,
            submit: {
              icon: Plus,
              label: form.duplicates ? 'Trotzdem neu anlegen' : ADD_CUSTOMER,
              pending: form.isLoading,
              pendingLabel: 'Wird erstellt…',
            },
          },
        }}
      />
    </>
  );
}
