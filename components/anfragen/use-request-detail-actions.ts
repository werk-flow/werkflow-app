'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useBanner } from '@/components/ui/banner';
import { usePendingTask } from '@/hooks/use-server-action';
import { useSettleOnChange, type SettleOnChange } from '@/hooks/use-settle-on-change';
import { promoteCallerToClient, reopenClientRequest, updateClientRequest } from '@/lib/requests/actions';
import { requestCallerKey, type CallerMatch, type ClientRequest } from '@/lib/requests/types';
import { describeFailure } from '@werkflow/copy/action-messages';
import { useAttemptKey } from './use-attempt-key';

const PROMOTE_ERROR_MESSAGES = {
  caller_name_required: 'Zum Anlegen wird mindestens der Name der Anruferin / des Anrufers benötigt.',
  caller_matches_customer:
    'Inzwischen passt ein vorhandener Kunde zur Anruferin / zum Anrufer. Prüf die Treffer oder leg trotzdem neu an.',
  request_changed:
    'Die Kontaktdaten der Anfrage haben sich gerade geändert. Prüfe sie und versuche es erneut.',
} satisfies Record<string, string>;

export type RequestCustomer = { clientId: string; siteId?: string | null; contactId?: string | null };

interface RequestDetailActions {
  isPending: boolean;
  isSettling: boolean;
  /** The status the header shows: the optimistic echo, else the stored one. */
  shownStatus: ClientRequest['status'];
  headerActionError: string | null;
  /** A failed assignment or promotion, shown in the customer card. */
  customerActionError: string | null;
  /** The first press found matching customers; the next press creates one anyway. */
  promoteArmed: boolean;
  markSettling: () => void;
  handleStatusToggle: () => void;
  handleReopen: () => void;
  /** Assigns a customer, and answers whether it was saved. */
  assignCustomer: (customer: RequestCustomer) => Promise<boolean>;
  handleAssignMatch: (match: CallerMatch) => void;
  handlePromote: () => void;
}

/** What the detail actions share: the request, the pending task, the banner, the router and settling. */
type DetailActionContext = {
  requestId: string;
  runPendingTask: ReturnType<typeof usePendingTask>['run'];
  showBanner: ReturnType<typeof useBanner>['showBanner'];
  router: ReturnType<typeof useRouter>;
  markSettling: () => void;
};

/**
 * The open / in-Klärung toggle with its undo. The toggle shows its target at
 * once; the echo ends when the refreshed request arrives, or with the error
 * when the server refuses.
 */
function useRequestStatusToggle({
  request,
  context: { runPendingTask, showBanner, router },
  runSettle,
  waitForChange,
  setHeaderActionError,
}: {
  request: ClientRequest;
  context: DetailActionContext;
  runSettle: ReturnType<typeof usePendingTask>['run'];
  waitForChange: SettleOnChange;
  setHeaderActionError: (error: string | null) => void;
}): Pick<RequestDetailActions, 'shownStatus' | 'handleStatusToggle'> {
  const [statusEcho, setStatusEcho] = useState<'offen' | 'in_klaerung' | null>(null);
  const shownStatus = statusEcho ?? request.status;

  function changeStatus(nextStatus: 'offen' | 'in_klaerung', previousStatus: 'offen' | 'in_klaerung'): void {
    setHeaderActionError(null);
    setStatusEcho(nextStatus);
    void runPendingTask(async () => {
      const result = await updateClientRequest(request.id, { status: nextStatus }).catch(() => null);
      if (!result?.success) {
        setStatusEcho(null);
        setHeaderActionError('Der Status konnte nicht geändert werden. Bitte versuche es erneut.');
        return;
      }
      showBanner({
        variant: 'success',
        message: nextStatus === 'in_klaerung' ? 'Anfrage ist jetzt in Klärung.' : 'Anfrage ist wieder offen.',
        actionLabel: 'Rückgängig',
        onAction: () => changeStatus(previousStatus, nextStatus),
      });
      router.refresh();
      void runSettle(async () => {
        await waitForChange();
        setStatusEcho(null);
      });
    });
  }

  function handleStatusToggle(): void {
    if (shownStatus !== 'offen' && shownStatus !== 'in_klaerung') return;
    changeStatus(shownStatus === 'offen' ? 'in_klaerung' : 'offen', shownStatus);
  }

  return { shownStatus, handleStatusToggle };
}

/**
 * The customer card's actions: assign a matching customer in one press, or
 * create a new one. While the caller matches a customer, the first press only
 * arms the create button; the second creates the customer anyway. A refresh
 * that brings another caller disarms it, so their matches are checked again;
 * the server refuses a second press that arrives before that refresh.
 */
function useCustomerCardActions(
  request: ClientRequest,
  hasCallerMatches: boolean,
  { runPendingTask, showBanner, router, markSettling }: DetailActionContext,
): Pick<
  RequestDetailActions,
  'customerActionError' | 'promoteArmed' | 'assignCustomer' | 'handleAssignMatch' | 'handlePromote'
> {
  // `caller` is set while the message speaks of that caller alone: it leaves the page with them.
  const [failure, setFailure] = useState<{ message: string; caller?: string | undefined } | null>(null);
  const [armedCaller, setArmedCaller] = useState<string | null>(null);
  const caller = requestCallerKey(request);
  // Another caller ends the confirmation and the message for good: neither comes back with the first one.
  if (armedCaller !== null && armedCaller !== caller) setArmedCaller(null);
  if (failure?.caller !== undefined && failure.caller !== caller) setFailure(null);
  const promoteArmed = armedCaller === caller;
  const customerActionError = failure?.message ?? null;
  // One promotion until it succeeds: a retry after a lost answer returns its customer.
  const promotion = useAttemptKey();

  async function saveCustomer(customer: RequestCustomer, message: string): Promise<boolean> {
    const result = await updateClientRequest(request.id, customer).catch(() => null);
    if (!result?.success) return false;
    showBanner({ variant: 'success', message });
    router.refresh();
    markSettling();
    return true;
  }

  function handleAssignMatch(match: CallerMatch): void {
    setFailure(null);
    void runPendingTask(async () => {
      if (!(await saveCustomer({ clientId: match.clientId }, `${match.clientName} wurde zugeordnet.`)))
        setFailure({
          message: `${match.clientName} konnte nicht zugeordnet werden. Bitte versuche es erneut.`,
        });
    });
  }

  function handlePromote(): void {
    setFailure(null);
    if (!request.callerName?.trim()) {
      setFailure({ message: PROMOTE_ERROR_MESSAGES.caller_name_required });
      return;
    }
    if (hasCallerMatches && !promoteArmed) {
      setArmedCaller(caller);
      return;
    }
    void runPendingTask(async () => {
      const result = await promoteCallerToClient(
        request.id,
        { createDespiteMatches: promoteArmed, confirmedCaller: promoteArmed ? caller : undefined },
        promotion.attemptKey,
      ).catch(() => null);
      if (!result?.success) {
        const matched = result?.error === 'caller_matches_customer';
        if (matched) setArmedCaller(caller);
        if (matched || result?.error === 'request_changed') router.refresh();
        const message = 'Der Kunde konnte nicht angelegt werden.';
        setFailure({
          message: result ? describeFailure(result.error, PROMOTE_ERROR_MESSAGES, message) : message,
          caller: matched ? caller : undefined,
        });
        return;
      }
      promotion.renewAttemptKey();
      showBanner({
        variant: 'success',
        message: 'Kunde wurde angelegt und der Anfrage zugeordnet.',
      });
      router.refresh();
      markSettling();
    });
  }

  return {
    customerActionError,
    promoteArmed,
    assignCustomer: (customer) => saveCustomer(customer, 'Kunde wurde zugeordnet.'),
    handleAssignMatch,
    handlePromote,
  };
}

/**
 * Header and customer actions of one request with their
 * pending and error state. `hasCallerMatches` is whether the page shows
 * customers the caller may already be.
 */
export function useRequestDetailActions(
  request: ClientRequest,
  hasCallerMatches: boolean,
): RequestDetailActions {
  const router = useRouter();
  const { run: runPendingTask, isPending } = usePendingTask();
  // After a confirmed change the header keeps its indicator until the
  // refreshed request lands (settling), without disabling the actions.
  const { run: runSettle, isPending: isSettling } = usePendingTask();
  const waitForChange = useSettleOnChange(request);
  const { showBanner } = useBanner();

  function markSettling(): void {
    void runSettle(waitForChange);
  }

  const context: DetailActionContext = {
    requestId: request.id,
    runPendingTask,
    showBanner,
    router,
    markSettling,
  };
  // Failures render where the action was taken: header or customer.
  const [headerActionError, setHeaderActionError] = useState<string | null>(null);
  const customer = useCustomerCardActions(request, hasCallerMatches, context);
  const { shownStatus, handleStatusToggle } = useRequestStatusToggle({
    request,
    context,
    runSettle,
    waitForChange,
    setHeaderActionError,
  });

  function handleReopen(): void {
    setHeaderActionError(null);
    void runPendingTask(async () => {
      const result = await reopenClientRequest(request.id).catch(() => null);
      if (!result?.success) {
        setHeaderActionError('Die Anfrage konnte nicht wieder geöffnet werden.');
        return;
      }
      showBanner({ variant: 'success', message: 'Anfrage wurde wieder geöffnet.' });
      router.refresh();
      markSettling();
    });
  }

  return {
    isPending,
    isSettling,
    shownStatus,
    headerActionError,
    markSettling,
    handleStatusToggle,
    handleReopen,
    ...customer,
  };
}
