'use client';

import { Check, Pencil } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import type { RecordGroups } from '@/components/shared/record-groups';
import { useBusyIds } from '@/hooks/use-busy-id';
import { usePendingTask } from '@/hooks/use-server-action';
import { useSettleOnChange } from '@/hooks/use-settle-on-change';
import type { ClientFollowUp, CustomerRelationshipBundle } from '@/lib/customer-relationships/types';
import type { ClientContact } from '@/lib/clients/types';
import { CommunicationPreferencesSection } from './communication-preferences-section';
import { CustomerFollowUpDialog } from './customer-follow-up-dialog';
import { CustomerTimelineSection } from './customer-timeline-section';
import { FollowUpMarkers, followUpDueText } from './follow-up-parts';
import { FollowUpsSection } from './follow-ups-section';
import { useCustomerTimeline } from './use-customer-timeline';
import { useFollowUpEditor } from './use-follow-up-editor';

// Busy id for the communication settings, which have no row of their own, so
// the section header can show them settling.
const COMMUNICATION_ID = 'communication';

/** What the sections hold while the read failed: the page shows the failure instead of them. */
const EMPTY_BUNDLE: CustomerRelationshipBundle = {
  timeline: { items: [], nextCursor: null },
  followUps: [],
  followUpOwners: [],
  communicationSettings: null,
  communicationPreferences: [],
};

type RecordNextStep = Pick<Extract<RecordGroups, { kind: 'ready' }>, 'next'>;

/** The earliest open follow-up as the page's next step; without one the page has none. */
function followUpNextStep(
  followUp: ClientFollowUp | undefined,
  editor: Pick<ReturnType<typeof useFollowUpEditor>, 'openExistingFollowUp' | 'transitionFollowUp'>,
  isBusy: (id: string) => boolean,
): RecordNextStep {
  if (!followUp) return {};
  return {
    next: {
      title: `Nächster Schritt: ${followUp.title}`,
      detail: (
        <div className="flex flex-wrap items-center gap-x-2.5 wrap-anywhere">
          <FollowUpMarkers followUp={followUp} />
          <span>{[followUpDueText(followUp), followUp.note].filter(Boolean).join(' · ')}</span>
        </div>
      ),
      action: {
        id: 'complete-follow-up',
        label: 'Erledigen',
        accessibleName: 'Nächsten Schritt erledigen',
        icon: Check,
        pending: isBusy(followUp.id),
        onClick: () => editor.transitionFollowUp(followUp, 'completed'),
      },
      secondary: [
        {
          id: 'edit-follow-up',
          label: 'Bearbeiten',
          accessibleName: 'Nächsten Schritt bearbeiten',
          icon: Pencil,
          onClick: () => editor.openExistingFollowUp(followUp),
        },
      ],
    },
  };
}

/**
 * The next step, the follow-ups, the contact rules and the history of a customer, for the page to place.
 * The list, the next step and the history open the same editor, so the bundle, the pending rows and the
 * refresh stay here. `bundle` is null for a failed read.
 */
export function useCustomerRelationshipSections({
  clientId,
  currentUserId,
  contacts,
  bundle: initialBundle,
}: {
  clientId: string;
  currentUserId: string;
  contacts: ClientContact[];
  bundle: CustomerRelationshipBundle | null;
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const focusedFollowUpId = searchParams.get('followUp');
  const { run: runRelationshipTask, isPending } = usePendingTask();
  // Row actions (erledigen, abbrechen) and the settle window after a dialog
  // save mark only the affected follow-up; the other rows stay usable.
  const { run: runRowTask, isBusy } = useBusyIds();
  const waitForBundle = useSettleOnChange(initialBundle);
  const timeline = useCustomerTimeline({
    clientId,
    initialBundle: initialBundle ?? EMPTY_BUNDLE,
    runTask: runRelationshipTask,
  });
  const { bundle } = timeline;
  const followUps = useFollowUpEditor({
    clientId,
    currentUserId,
    bundle,
    runTask: runRelationshipTask,
    runRowTask,
    waitForBundle,
  });

  return {
    nextStep: followUpNextStep(followUps.openFollowUps[0], followUps, isBusy),
    followUps: (
      <FollowUpsSection
        openFollowUps={followUps.openFollowUps}
        historicFollowUps={followUps.historicFollowUps}
        focusedFollowUpId={focusedFollowUpId}
        isBusy={isBusy}
        onCreateFollowUp={() => followUps.openNewFollowUp()}
        onEditFollowUp={followUps.openExistingFollowUp}
        onTransitionFollowUp={followUps.transitionFollowUp}
      />
    ),
    preferences: (
      <CommunicationPreferencesSection
        clientId={clientId}
        contacts={contacts}
        bundle={bundle}
        isPending={isPending}
        isSettling={isBusy(COMMUNICATION_ID)}
        onSaved={() => {
          router.refresh();
          void runRowTask(COMMUNICATION_ID, waitForBundle);
        }}
        runTask={runRelationshipTask}
      />
    ),
    timeline: (
      <CustomerTimelineSection
        visibleTimeline={timeline.visibleTimeline}
        timelineFilter={timeline.timelineFilter}
        olderTimelineCursor={timeline.olderTimelineCursor}
        isPending={isPending}
        onTimelineFilterChange={timeline.setTimelineFilter}
        onLoadOlder={timeline.loadOlderTimeline}
        onFollowUp={followUps.openNewFollowUp}
      />
    ),
    dialog: (
      <WorkspaceFollowUpDialog
        followUps={followUps}
        followUpOwners={bundle.followUpOwners}
        isPending={isPending}
      />
    ),
  };
}

/** The follow-up dialog, bound to the workspace's follow-up editor. */
function WorkspaceFollowUpDialog({
  followUps,
  followUpOwners,
  isPending,
}: {
  followUps: ReturnType<typeof useFollowUpEditor>;
  followUpOwners: CustomerRelationshipBundle['followUpOwners'];
  isPending: boolean;
}) {
  return (
    <CustomerFollowUpDialog
      followUpDraft={followUps.followUpDraft}
      followUpOwners={followUpOwners}
      followUpError={followUps.followUpError}
      followUpTitleError={followUps.followUpTitleError}
      followUpOwnerError={followUps.followUpOwnerError}
      followUpDueError={followUps.followUpDueError}
      isPending={isPending}
      onDraftChange={followUps.setFollowUpDraft}
      onSave={followUps.saveFollowUp}
      onClose={followUps.closeFollowUpDialog}
    />
  );
}
