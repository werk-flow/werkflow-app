'use client';

import { useState, type ReactElement, type ReactNode } from 'react';
import { CheckCircle2, Circle, UserRoundCheck } from 'lucide-react';

import { RecordPage } from '@/components/shared/record-page';
import { RegionLoadError } from '@/components/shared/region-load-error';
import { SectionTitle } from '@/components/shared/section-title';
import { Badge, StatusPill } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { useRealtimeRouterRefresh } from '@/hooks/use-realtime-router-refresh';
import type { LedJob, LedProjectOverview } from '@/lib/projects/work-lead-types';
import { formatGermanDate } from '@/lib/utils';
import { WORK_EXECUTION_LABELS } from '@/lib/work-lifecycle/types';
import { JOB_BACK } from '../job-detail/job-record-labels';
import { WorkArtifactsSection } from '../artifacts/work-artifacts-section';

type LeadViewer = { currentUserId: string };

/**
 * The project page of a „Projektleitung“ who works on none of its jobs: the
 * project's own Arbeitsnachweise and every job they lead.
 */
export function LedProjectPage({
  overview,
  scopeSection,
  ...viewer
}: LeadViewer & {
  overview: LedProjectOverview;
  /** The server-rendered „Auftragsumfang“ without prices. */
  scopeSection: ReactNode;
}): ReactElement {
  return (
    <RecordPage
      variant="standard"
      back={JOB_BACK}
      number={overview.projectNumber ?? 'Projekt'}
      state={{
        kind: 'ready',
        title: overview.name,
        utility: 'Du bist die Projektleitung.',
        main: [
          { id: 'scope', region: <>{scopeSection}</> },
          {
            id: 'evidence',
            region: (
              <WorkArtifactsSection
                bare
                refreshOnLeadSignal
                targetType="project"
                targetId={overview.projectId}
                initialArtifacts={overview.projectArtifacts}
                isManager={false}
                currentUserId={viewer.currentUserId}
                documents={[]}
                readOnly
              />
            ),
          },
          { id: 'led', region: <LedJobsSection overview={overview} {...viewer} /> },
        ],
      }}
    />
  );
}

/**
 * Every job of the project its „Projektleitung“ leads, in the lead's
 * projection: scope, instructions and Arbeitsnachweise, no price, cost or
 * customer record. A failed read shows its retry.
 */
export function LedJobsSection({
  overview,
  currentUserId,
}: LeadViewer & { overview: LedProjectOverview | 'failed' }): ReactElement {
  // The lead reads no row of a job they are not on: a change of the project's
  // jobs, instructions and Arbeitsnachweise touches the lead's own holding.
  useRealtimeRouterRefresh({ tables: ['work_leads'] });
  // One job's Arbeitsnachweise at a time: each list keeps its own live view.
  const [openJobId, setOpenJobId] = useState<string | null>(null);
  return (
    <section aria-labelledby="led-jobs-title" className="space-y-4" data-testid="led-jobs-section">
      <SectionTitle
        id="led-jobs-title"
        icon={<UserRoundCheck className="size-4" />}
        className="text-foreground"
      >
        Deine Projektleitung
      </SectionTitle>
      {overview === 'failed' ? (
        <RegionLoadError title="Die Aufträge deiner Projektleitung konnten nicht geladen werden" />
      ) : overview.jobs.length === 0 ? (
        <EmptyState
          size="compact"
          title="Noch keine Aufträge, die du leitest."
          reason="In deinen Projekten gibt es noch keinen Auftrag."
          nextStep="Sobald das Büro welche anlegt, erscheinen sie hier."
        />
      ) : (
        <ul className="space-y-3">
          {overview.jobs.map((job) => (
            <LedJobItem
              key={job.id}
              job={job}
              open={openJobId === job.id}
              onToggle={() => setOpenJobId((current) => (current === job.id ? null : job.id))}
              currentUserId={currentUserId}
            />
          ))}
        </ul>
      )}
    </section>
  );
}

function LedJobItem({
  job,
  open,
  onToggle,
  ...viewer
}: LeadViewer & { job: LedJob; open: boolean; onToggle: () => void }) {
  const toReview = job.artifacts.filter(
    (artifact) => artifact.kind === 'change_work' && artifact.status === 'submitted',
  ).length;
  return (
    <li className="space-y-3 rounded-md border p-3" data-testid="led-job">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="font-medium break-words">{job.title}</p>
          <p className="text-xs text-muted-foreground">
            {[job.jobNumber, job.plannedDate ? `geplant ${formatGermanDate(job.plannedDate)}` : null]
              .filter(Boolean)
              .join(' · ')}
          </p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {job.executionState && (
            <StatusPill domain="work" state={job.executionState}>
              {WORK_EXECUTION_LABELS[job.executionState]}
            </StatusPill>
          )}
          {toReview > 0 && <Badge variant="outline">{toReview} zur Prüfung</Badge>}
        </div>
      </div>
      {job.requestedOutcome && <p className="text-sm whitespace-pre-line">{job.requestedOutcome}</p>}
      {job.instructions.length > 0 && (
        <ul className="space-y-1 text-sm" aria-label={`Arbeitsschritte zu ${job.title}`}>
          {job.instructions.map((instruction) => (
            <li key={instruction.id} className="flex items-start gap-2">
              {instruction.completed ? (
                <CheckCircle2
                  className="mt-0.5 size-4 shrink-0 text-muted-foreground"
                  aria-label="Erledigt"
                />
              ) : (
                <Circle className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-label="Offen" />
              )}
              <span className={instruction.completed ? 'text-muted-foreground' : undefined}>
                {instruction.content}
                {instruction.required ? '' : ' (optional)'}
              </span>
            </li>
          ))}
        </ul>
      )}
      <Button type="button" variant="outline" size="sm" onClick={onToggle} aria-expanded={open}>
        {open ? 'Nachweise ausblenden' : `Nachweise ansehen (${job.artifacts.length})`}
      </Button>
      {open && (
        <WorkArtifactsSection
          refreshOnLeadSignal
          targetType="job"
          targetId={job.id}
          initialArtifacts={job.artifacts}
          isManager={false}
          currentUserId={viewer.currentUserId}
          documents={[]}
          readOnly
        />
      )}
    </li>
  );
}
