'use client';

import { TextLink } from '@/components/ui/text-link';
import { useRealtimeRouterRefresh } from '@/hooks/use-realtime-router-refresh';
import { jobDetailHref, projectDetailHref } from '@/lib/jobs/routes';
import type { OfferWork } from '@/lib/orders/types';
import { isEventForRow, type RealtimeChangeEvent } from '@/lib/realtime/events';

/** The work's detail route: a job of a project lives under its project. */
function offerWorkHref(work: OfferWork): string {
  if (work.kind === 'project') return projectDetailHref({ id: work.id, projectNumber: work.number });
  const project = work.projectNumber ? { id: work.id, projectNumber: work.projectNumber } : null;
  return jobDetailHref({ id: work.id, jobNumber: work.number }, project);
}

/**
 * Whether a change can move the work's route: its own row (a new number or
 * project), or, for a job of a project, any project, whose id the page does
 * not hold. With `nachweise`, also one of the work's Nachweise; a removal names no work.
 */
function changesOfferWork(work: OfferWork, nachweise: boolean, event: RealtimeChangeEvent): boolean {
  if (event.table === 'work_artifacts') {
    return nachweise && (!event.new || event.new[work.kind === 'job' ? 'job_id' : 'project_id'] === work.id);
  }
  if (event.table === 'projects') {
    return work.kind === 'project' ? isEventForRow(event, work.id) : work.projectNumber !== null;
  }
  return work.kind === 'job' && isEventForRow(event, work.id);
}

/**
 * The link from an accepted offer to the work it became. A renumbered job or
 * project reads the page again, so an open offer page never links to a number
 * the work no longer has.
 */
export function OfferWorkLink({
  work,
  nachweise = false,
}: {
  work: OfferWork;
  /** A Nachtragsangebot's page also reads again when a Nachweis of the work changes: a new revision outdates it. */
  nachweise?: boolean;
}) {
  useRealtimeRouterRefresh({
    tables: ['jobs', 'projects', 'work_artifacts'],
    eventFilter: (event) => changesOfferWork(work, nachweise, event),
  });
  return <TextLink href={offerWorkHref(work)}>{`${work.number} „${work.title}“`}</TextLink>;
}
