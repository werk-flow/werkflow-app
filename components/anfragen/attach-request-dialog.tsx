'use client';

import { Fragment, useState } from 'react';
import { useRouter } from 'next/navigation';

import { JobPickerRadioMark } from '@/components/job-picker-modal-options';
import { DialogLayout } from '@/components/shared/dialog-layout';
import { useBanner } from '@/components/ui/banner';
import { EmptyState } from '@/components/ui/empty-state';
import { ErrorText } from '@/components/ui/error-text';
import { PlainButton } from '@/components/ui/plain-button';
import { SearchInput } from '@/components/ui/search-input';
import { SectionError } from '@/components/ui/section-error';
import { Skeleton } from '@/components/ui/skeleton';
import { useServerAction } from '@/hooks/use-server-action';
import { ANSWER_LOST, describeFailure } from '@werkflow/copy/action-messages';
import { attachRequestToWork } from '@/lib/requests/attach-actions';
import { WORK_TARGET_KIND_LABELS, requestWorkHref, type RequestWorkTarget } from '@/lib/requests/types';
import { focusFirstInvalidField } from '@/lib/ui/field-validation';
import { cn } from '@/lib/utils';
import { useAttemptKey } from './use-attempt-key';
import { useRequestWorkTargets } from './use-request-work-targets';

const WORK_LIST_ID = 'attach-request-work';
const WORK_REQUIRED_MESSAGE = 'Wähl die Arbeit aus, zu der die Anfrage gehört.';
const NOT_ATTACHED = 'Die Anfrage konnte nicht hinzugefügt werden.';

const ATTACH_ERROR_MESSAGES = {
  already_attached: 'Diese Anfrage wurde schon zu anderer Arbeit hinzugefügt.',
  request_not_editable: 'Die Anfrage ist nicht mehr offen. Lade die Seite neu.',
  client_required: 'Ordne der Anfrage zuerst einen Kunden zu.',
  work_not_found: 'Diese Arbeit gibt es nicht mehr. Wähl eine andere.',
  work_client_mismatch: 'Diese Arbeit gehört zu einem anderen Kunden. Wähl eine andere.',
  work_closed: 'Diese Arbeit ist inzwischen abgeschlossen. Wähl eine andere.',
} satisfies Record<string, string>;

/** „Auftrag A-51 · Lindenhof 1 · Lindenstraße 1, 10115 Berlin“ */
function targetLine(target: RequestWorkTarget): string {
  const kind = WORK_TARGET_KIND_LABELS[target.kind];
  return [target.number ? `${kind} ${target.number}` : kind, target.siteLabel].filter(Boolean).join(' · ');
}

function WorkTargetLoadingRows() {
  return (
    <div className="space-y-0.5" role="status" aria-busy="true">
      <span className="sr-only">Offene Arbeit wird geladen.</span>
      {Array.from({ length: 4 }, (_, index) => (
        <div key={index} className="flex items-center gap-3 rounded-lg px-3 py-2.5">
          <Skeleton className="size-5 shrink-0 rounded-full" />
          <Skeleton className="h-4 w-48 max-w-full" />
        </div>
      ))}
    </div>
  );
}

function WorkTargetRow({
  target,
  checked,
  disabled,
  onSelect,
}: {
  target: RequestWorkTarget;
  checked: boolean;
  disabled: boolean;
  onSelect: (target: RequestWorkTarget) => void;
}) {
  return (
    <PlainButton
      role="radio"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onSelect(target)}
      className={cn(
        'flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm transition-colors',
        checked ? 'bg-accent' : 'enabled:hover:bg-hover',
        'disabled:opacity-50',
      )}
    >
      <JobPickerRadioMark checked={checked} />
      <span className="min-w-0 flex-1">
        <span className="line-clamp-2 block break-words font-medium">{target.title}</span>
        <span className="block truncate text-xs text-muted-foreground">{targetLine(target)}</span>
      </span>
    </PlainButton>
  );
}

function WorkTargetGroupLabel({ children }: { children: string }) {
  return <p className="px-3 pb-1 pt-3 text-xs font-medium text-muted-foreground">{children}</p>;
}

/**
 * The customer's open work as one radio list, the request's site first. A
 * selection the search hides stays pinned on top, so „Hinzufügen“ never
 * submits work the user cannot see.
 */
function WorkTargetList({
  targets,
  pinned,
  selectedId,
  disabled,
  onSelect,
  invalid,
}: {
  targets: RequestWorkTarget[];
  pinned: RequestWorkTarget | null;
  selectedId: string | null;
  disabled: boolean;
  onSelect: (target: RequestWorkTarget) => void;
  invalid: boolean;
}) {
  const atSiteCount = targets.filter((target) => target.atRequestSite).length;
  const grouped = pinned !== null || (atSiteCount > 0 && atSiteCount < targets.length);
  return (
    <div
      id={WORK_LIST_ID}
      tabIndex={-1}
      role="radiogroup"
      aria-label="Offene Arbeit des Kunden"
      aria-invalid={invalid || undefined}
      aria-describedby={invalid ? `${WORK_LIST_ID}-error` : undefined}
      className="space-y-0.5 rounded-lg outline-none"
    >
      {pinned && (
        <>
          <WorkTargetGroupLabel>Deine Auswahl</WorkTargetGroupLabel>
          <WorkTargetRow target={pinned} checked disabled={disabled} onSelect={onSelect} />
        </>
      )}
      {targets.map((target, index) => (
        <Fragment key={target.id}>
          {grouped && (index === 0 || index === atSiteCount) && (
            <WorkTargetGroupLabel>
              {target.atRequestSite ? 'Am Einsatzort der Anfrage' : 'Weitere offene Arbeit des Kunden'}
            </WorkTargetGroupLabel>
          )}
          <WorkTargetRow
            target={target}
            checked={selectedId === target.id}
            disabled={disabled}
            onSelect={onSelect}
          />
        </Fragment>
      ))}
    </div>
  );
}

/** The search, the list and its loading, failure, empty and overflow states. */
function WorkTargetPicker({
  requestId,
  selected,
  disabled,
  onSelect,
  invalid,
}: {
  requestId: string;
  selected: RequestWorkTarget | null;
  /** The save runs: its work stays the choice, so a retry after a lost answer names the same work. */
  disabled: boolean;
  onSelect: (target: RequestWorkTarget) => void;
  invalid: boolean;
}) {
  const { search, setSearch, searchedQuery, targets, hasMore, loading, failure } =
    useRequestWorkTargets(requestId);
  // A failed read shows no list, so a selection then stays pinned above the error.
  const shown = failure ? [] : targets;
  const pinned = selected && !shown?.some((target) => target.id === selected.id) ? selected : null;
  return (
    <div className="space-y-3">
      <SearchInput
        value={search}
        onValueChange={setSearch}
        pending={loading && targets !== undefined}
        placeholder="Nummer, Titel oder Einsatzort…"
        aria-label="Offene Arbeit durchsuchen"
      />
      {failure ? (
        <>
          {pinned && (
            <WorkTargetList
              targets={[]}
              pinned={pinned}
              selectedId={pinned.id}
              disabled={disabled}
              onSelect={onSelect}
              invalid={invalid}
            />
          )}
          <SectionError failure={failure} />
        </>
      ) : targets === undefined ? (
        <WorkTargetLoadingRows />
      ) : (
        <>
          {(targets.length > 0 || pinned) && (
            <WorkTargetList
              targets={targets}
              pinned={pinned}
              selectedId={selected?.id ?? null}
              disabled={disabled}
              onSelect={onSelect}
              invalid={invalid}
            />
          )}
          {targets.length === 0 &&
            (searchedQuery ? (
              <EmptyState
                title="Keine offene Arbeit gefunden"
                reason="Zu deiner Suche passt keine offene Arbeit dieses Kunden."
                resetLabel="Suche leeren"
                onReset={() => setSearch('')}
              />
            ) : (
              <EmptyState
                title="Noch keine offene Arbeit bei diesem Kunden"
                reason="Für diesen Kunden läuft gerade kein Auftrag und kein Projekt."
                nextStep="Wandle die Anfrage stattdessen in neue Arbeit um."
              />
            ))}
          {hasMore && (
            <p className="px-3 text-xs text-muted-foreground">
              Es gibt weitere offene Arbeit. Grenz die Suche ein, um sie zu sehen.
            </p>
          )}
        </>
      )}
    </div>
  );
}

type AttachDialogProps = {
  requestId: string;
  onClose: () => void;
  /** Fires after the server confirmed; the page marks itself until refreshed props land. */
  onSaved: () => void;
};

/** Attaches an open request with a customer to an open job, project or Servicefall of that customer. */
export function AttachRequestDialog({
  open,
  onOpenChange,
  ...props
}: Omit<AttachDialogProps, 'onClose'> & { open: boolean; onOpenChange: (open: boolean) => void }) {
  return open ? <AttachDialog {...props} onClose={() => onOpenChange(false)} /> : null;
}

/** One opening, one attempt key: a retry after a lost answer returns the first entry. */
function AttachDialog({ requestId, onClose, onSaved }: AttachDialogProps) {
  const router = useRouter();
  const { showBanner } = useBanner();
  const attempt = useAttemptKey();
  const [selected, setSelected] = useState<RequestWorkTarget | null>(null);
  const [attempted, setAttempted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const selectionError = attempted && !selected ? WORK_REQUIRED_MESSAGE : undefined;

  const { run, isPending } = useServerAction(async (target: RequestWorkTarget) => {
    setError(null);
    const result = await attachRequestToWork(
      requestId,
      { kind: target.kind, id: target.id },
      attempt.attemptKey,
    ).catch(() => null);
    if (!result?.success) {
      setError(result ? describeFailure(result.error, ATTACH_ERROR_MESSAGES, NOT_ATTACHED) : ANSWER_LOST);
      return;
    }
    const href = requestWorkHref(target);
    const label = targetLine({ ...target, siteLabel: null });
    onClose();
    showBanner({
      variant: 'success',
      message: `Anfrage wurde zu ${label} hinzugefügt.`,
      actionLabel: 'Öffnen',
      onAction: () => router.push(href),
    });
    router.refresh();
    onSaved();
  });

  function submit(): void {
    setAttempted(true);
    if (selected) void run(selected);
    else focusFirstInvalidField({ [WORK_LIST_ID]: WORK_REQUIRED_MESSAGE });
  }

  return (
    <DialogLayout
      open
      onOpenChange={onClose}
      size="md"
      workspace
      title="Zu bestehender Arbeit hinzufügen"
      description="Anliegen und Beschreibung kommen in den Verlauf der gewählten Arbeit, Dokumente und Bilder werden dort mit verknüpft. Danach ist die Anfrage erledigt und lässt sich nicht mehr umwandeln."
      state={{
        kind: 'form',
        form: {
          kind: 'ready',
          onSubmit: submit,
          submit: { label: 'Hinzufügen', pending: isPending },
          error,
          sections: [
            {
              fields: (
                <div className="min-w-0">
                  <WorkTargetPicker
                    requestId={requestId}
                    selected={selected}
                    disabled={isPending}
                    onSelect={(target) => {
                      setSelected(target);
                      setError(null);
                    }}
                    invalid={Boolean(selectionError)}
                  />
                  <ErrorText id={`${WORK_LIST_ID}-error`} field>
                    {selectionError}
                  </ErrorText>
                </div>
              ),
            },
          ],
        },
      }}
    />
  );
}
