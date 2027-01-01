'use client';

import { createContext, useContext, type ReactNode } from 'react';

import { useGroupReadWith, useRouteRetry } from '@/hooks/use-group-read';

/**
 * The job page's one retry. Next hands every reader of the router a new context whenever somebody navigates,
 * and keeps the page a person left in the background. Read at the top of the page, the router therefore
 * rendered the whole hidden page again on the way back to the list (`lab.office.job-back`). This provider
 * reads it instead, and its children stay as they are.
 */
const JobRouteRetryContext = createContext<ReturnType<typeof useRouteRetry> | null>(null);

export function JobRouteRetry({ children }: { children: ReactNode }) {
  return <JobRouteRetryContext value={useRouteRetry()}>{children}</JobRouteRetryContext>;
}

export function useJobRouteRetry() {
  const retry = useContext(JobRouteRetryContext);
  if (!retry) throw new Error('A part of the job page stands outside its route retry.');
  return retry;
}

/** The last successful read of this job, with the page's retry. */
export function useJobGroupRead<T>(read: T | null, jobId: string) {
  return useGroupReadWith(useJobRouteRetry(), read, jobId);
}
