'use client';

import { jobSectionHeading } from '@/components/auftraege/shared/job-section-heading';
import { StaleRegion } from '@/components/shared/stale-region';
import { EmptyState } from '@/components/ui/empty-state';
import { SectionError } from '@/components/ui/section-error';
import { PlainButton } from '@/components/ui/plain-button';
import { memo, useCallback, useState, type Dispatch, type ReactElement, type SetStateAction } from 'react';
import { useSearchParams } from 'next/navigation';
import { ChevronRight, FileText, Plus } from 'lucide-react';

import { StatusPill } from '@/components/ui/badge';
import { KindIcon } from '@/components/ui/kind-icon';
import { useHydrated } from '@/hooks/use-hydrated';
import { useLiveView } from '@/hooks/use-live-view';
import { isLeadSignal, withLeadSignal } from '@/lib/projects/work-lead-signal';
import type { ReadFailure } from '@/hooks/use-client-read';
import type { OrganizationDocument } from '@/lib/documents/types';
import { readInBackground } from '@/lib/data/background-read-client';
import {
  WORK_ARTIFACT_KIND_LABELS,
  WORK_ARTIFACT_STATUS_LABELS,
  NO_RECORDED_VISIT,
  type RecordedVisitWindow,
  type WorkArtifactSummary,
  type WorkArtifactTimeSourceOption,
} from '@/lib/work-artifacts/types';
import {
  noteDraftsOnDevice,
  useArtifactCode,
  type ArtifactCode,
  type DraftDevice,
  type RestoredDraft,
} from './use-device-drafts';
import type { WorkArtifactTarget } from '@/lib/work-artifacts/types';
import type { WorkArtifactEvidenceRequirement } from './work-artifact-content';

type WorkArtifactsSectionProps = WorkArtifactTarget & {
  initialArtifacts: WorkArtifactSummary[];
  isManager: boolean;
  currentUserId: string;
  documents: OrganizationDocument[];
  /** The document read failed; only the document choice shows it. */
  documentsFailure?: ReadFailure | null;
  evidenceRequirements?: WorkArtifactEvidenceRequirement[];
  timeEntryOptions?: WorkArtifactTimeSourceOption[];
  /** The viewer's recorded time of today on the job: a new work report's Beginn and Ende. */
  recordedVisit?: RecordedVisitWindow;
  instructionOptions?: Array<{ id: string; label: string }>;
  defaultSiteId?: string | undefined;
  readOnly?: boolean;
  /**
   * The viewer leads the work as its „Projektleitung“ without working on it:
   * no Arbeitsnachweis event reaches them, so the list also reads fresh when
   * their lead holding is touched.
   */
  refreshOnLeadSignal?: boolean;
  /** The dialog's code when the page brings it along; otherwise the section downloads it. */
  ownCode?: ArtifactCode;
  bare?: boolean;
};

export function WorkArtifactsSection({
  targetType,
  targetId,
  initialArtifacts,
  isManager,
  currentUserId,
  evidenceRequirements = [],
  timeEntryOptions = [],
  recordedVisit = NO_RECORDED_VISIT,
  instructionOptions = [],
  readOnly = false,
  bare = false,
  refreshOnLeadSignal = false,
  ownCode,
  ...dialogOptions
}: WorkArtifactsSectionProps): ReactElement {
  const { selectedId, editing, restoredDraft, draftDevice, ...open } = useOpenArtifact(initialArtifacts);
  // Newest version seen per artifact while the dialog is open. The dialog
  // compares it with its loaded version, so the user's own writes never
  // raise the remote-change hint.
  const [remoteVersions, setRemoteVersions] = useState<Record<string, number>>({});

  // The dialog and everything only it needs load apart from the office pages' own code. A field
  // worker's page brings it along (`FieldWorkArtifactsSection`) and takes it up once idle.
  const { code, failure } = useArtifactCode(currentUserId, editing, !isManager && !readOnly, ownCode);
  const view = useWorkArtifactsLiveView(
    { targetType, targetId, initialArtifacts, editing, setRemoteVersions },
    refreshOnLeadSignal,
  );
  useLaterRouteArtifacts(view, initialArtifacts, editing);
  const artifacts = view.data ?? initialArtifacts;

  return (
    <div
      id="arbeitsnachweise"
      data-testid="work-artifacts-section"
      className={bare ? undefined : 'rounded-lg border bg-card p-4 sm:p-5'}
    >
      <WorkArtifactList
        artifacts={artifacts}
        readOnly={readOnly}
        isStale={view.isStale}
        isRefreshing={view.isRefreshing}
        onRetry={view.replace}
        onCreate={open.create}
        onSelect={open.select}
      />
      {sectionDeviceDrafts({
        code,
        failure,
        currentUserId,
        jobId: targetType === 'job' ? targetId : null,
        onOpen: open.restore,
        onDevice: open.setDraftDevice,
      })}
      {code && (
        <code.WorkArtifactDialogHost
          open={editing}
          onOpenChange={open.change}
          targetType={targetType}
          targetId={targetId}
          artifactId={selectedId}
          initialSummary={artifacts.find((artifact) => artifact.id === selectedId) ?? null}
          isManager={isManager}
          currentUserId={currentUserId}
          {...dialogOptions}
          evidenceRequirements={evidenceRequirements}
          timeEntryOptions={timeEntryOptions}
          recordedVisit={recordedVisit}
          instructionOptions={instructionOptions}
          readOnly={readOnly}
          draftDevice={targetType === 'job' ? draftDevice : null}
          restoredDraft={restoredDraft}
          remoteVersions={remoteVersions}
          onRemoteUpdateHandled={() => setRemoteVersions({})}
          onClose={() => {
            open.close();
            setRemoteVersions({});
            void view.refresh();
          }}
        />
      )}
    </div>
  );
}

/** The drafts this device keeps, once the dialog's code is loaded; code that cannot load shows its retry. */
function sectionDeviceDrafts({
  code,
  failure,
  ...drafts
}: ReturnType<typeof useArtifactCode> & {
  currentUserId: string;
  jobId: string | null;
  onOpen: (restored: RestoredDraft) => void;
  onDevice: (device: DraftDevice | null) => void;
}) {
  if (failure) return <SectionError className="mt-4" failure={failure} />;
  return code ? <code.DeviceDrafts {...drafts} noteDrafts={noteDraftsOnDevice} /> : null;
}

/** Which Arbeitsnachweis the dialog shows: a saved one, a new one, or a draft of this job the device kept. */
function useOpenArtifact(initialArtifacts: WorkArtifactSummary[]) {
  const searchParams = useSearchParams();
  const [selectedId, setSelectedId] = useState<string | null>(() => {
    const requestedId = searchParams.get('arbeitsnachweis');
    return initialArtifacts.some((artifact) => artifact.id === requestedId) ? requestedId : null;
  });
  const [creating, setCreating] = useState(false);
  const [restoredDraft, setRestoredDraft] = useState<RestoredDraft | null>(null);
  // Only a job keeps drafts on the device; their code loads with the dialog for a new Arbeitsnachweis.
  const [draftDevice, setDraftDevice] = useState<DraftDevice | null>(null);
  const close = (): void => {
    setCreating(false);
    setRestoredDraft(null);
    setSelectedId(null);
  };
  return {
    selectedId,
    editing: Boolean(selectedId || creating),
    restoredDraft,
    draftDevice,
    setDraftDevice,
    select: setSelectedId,
    create: useCallback(() => setCreating(true), []),
    restore: (draft: RestoredDraft) => {
      setRestoredDraft(draft);
      setCreating(true);
    },
    /** The lazy load closes a dialog whose code could not download. */
    change: (next: boolean) => {
      if (!next) close();
    },
    close,
  };
}

type WorkArtifactsLiveViewOptions = WorkArtifactTarget & {
  initialArtifacts: WorkArtifactSummary[];
  editing: boolean;
  setRemoteVersions: Dispatch<SetStateAction<Record<string, number>>>;
};

/** The route's list, with the reports the live view already read in a newer version. */
function withNewerReports(route: WorkArtifactSummary[], live: WorkArtifactSummary[] = []) {
  return route.map((artifact) => {
    const known = live.find((entry) => entry.id === artifact.id);
    return known && known.version > artifact.version ? known : artifact;
  });
}

/** The section's live artifact list; while the dialog is open it records the newest remote versions instead. */
function useWorkArtifactsLiveView(
  { targetType, targetId, initialArtifacts, editing, setRemoteVersions }: WorkArtifactsLiveViewOptions,
  refreshOnLeadSignal: boolean,
) {
  return useLiveView<WorkArtifactSummary[]>({
    tables: withLeadSignal(['work_artifacts'], refreshOnLeadSignal),
    read: async ({ signal }) => {
      const result = await readInBackground('work-artifacts', { targetType, targetId }, signal);
      return result.success ? { ok: true, data: result.artifacts } : { ok: false };
    },
    initialData: initialArtifacts,
    resetKey: `${targetType}:${targetId}`,
    // While the artifact dialog is open, reads queue (one catch-up after
    // close); the in-dialog hint tells the editor a newer version exists.
    suspend: editing,
    eventFilter: (event) => {
      if (isLeadSignal(event)) return true;
      const row = event.new ?? event.old;
      const targetColumn = targetType === 'job' ? 'job_id' : 'project_id';
      const rowTarget = row?.[targetColumn];
      // DELETE payloads carry only id/organization_id — a missing column is relevant.
      if (row && rowTarget !== undefined && rowTarget !== targetId) return false;
      const rowId = row?.id;
      if (editing && typeof rowId === 'string') {
        // A DELETE carries no version, so it always counts as newer.
        const version = typeof row?.version === 'number' ? row.version : Number.MAX_SAFE_INTEGER;
        setRemoteVersions((current) => ({ ...current, [rowId]: Math.max(current[rowId] ?? 0, version) }));
      }
      return true;
    },
  });
}

/** A later answer of the route, such as a retried read, replaces the list once no dialog is open. */
function useLaterRouteArtifacts(
  view: ReturnType<typeof useWorkArtifactsLiveView>,
  initialArtifacts: WorkArtifactSummary[],
  editing: boolean,
) {
  const [routeArtifacts, setRouteArtifacts] = useState(initialArtifacts);
  if (initialArtifacts === routeArtifacts || editing) return;
  setRouteArtifacts(initialArtifacts);
  view.setData((live) => withNewerReports(initialArtifacts, live));
}

/** Loading the draft and dialog code in the background does not change the saved proofs. */
const WorkArtifactList = memo(function WorkArtifactList({
  artifacts,
  readOnly,
  isStale,
  isRefreshing,
  onRetry,
  onCreate,
  onSelect,
}: {
  artifacts: WorkArtifactSummary[];
  readOnly: boolean;
  isStale: boolean;
  isRefreshing: boolean;
  onRetry: () => Promise<unknown>;
  onCreate: () => void;
  onSelect: (artifactId: string) => void;
}) {
  // A click on server HTML is lost: the dialog opens only once React owns the button.
  const hydrated = useHydrated();
  const list =
    artifacts.length === 0 ? (
      <EmptyState
        size="compact"
        title="Noch keine Arbeitsnachweise erfasst."
        reason="Vor Ort hat noch niemand einen Nachweis angelegt."
        nextStep={
          readOnly
            ? 'Nachweise vom Einsatz erscheinen hier, sobald sie erfasst sind.'
            : 'Halte Bericht, Aufmaß oder Mangel über „Neu“ fest.'
        }
      />
    ) : (
      <div className="divide-y">
        {artifacts.map((artifact) => (
          <PlainButton
            key={artifact.id}
            type="button"
            data-artifact-id={artifact.id}
            disabled={!hydrated}
            onClick={() => onSelect(artifact.id)}
            className="flex min-h-14 w-full items-center gap-3 py-2 text-left hover:bg-hover"
          >
            <KindIcon action={FileText} />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-semibold">{artifact.currentRevision.title}</span>
              <span className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                <StatusPill domain="artifact" state={artifact.status}>
                  {WORK_ARTIFACT_STATUS_LABELS[artifact.status]}
                </StatusPill>
                {WORK_ARTIFACT_KIND_LABELS[artifact.kind]} · Version{' '}
                {artifact.currentRevision.revision_number}
              </span>
            </span>
            <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground" />
          </PlainButton>
        ))}
      </div>
    );
  return (
    <section aria-label="Arbeitsnachweise">
      {jobSectionHeading({
        title: 'Arbeitsnachweise',
        count: artifacts.length,
        refreshing: isRefreshing && 'Arbeitsnachweise werden aktualisiert',
        action: readOnly ? undefined : { label: 'Neu', icon: Plus, disabled: !hydrated, onClick: onCreate },
      })}
      <StaleRegion stale={isStale} onRetry={onRetry}>
        {list}
      </StaleRegion>
    </section>
  );
});
