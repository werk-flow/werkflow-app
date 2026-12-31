'use client';

import { useMemo, useState } from 'react';

import { useRealtimeRouterRefresh } from '@/hooks/use-realtime-router-refresh';
import type { Job, Project, ProjectWithDetails } from '@/lib/jobs/types';

type JobAssignmentMap = Record<string, string[]>;

type UseLiveAuftraegeDataArgs = {
  initialJobs: Job[];
  initialProjects: ProjectWithDetails[];
  initialJobAssignmentMap: JobAssignmentMap;
  showParkingReasons?: boolean;
};

export function useLiveAuftraegeData({
  initialJobs,
  initialProjects,
  initialJobAssignmentMap,
  showParkingReasons = false,
}: UseLiveAuftraegeDataArgs) {
  const [jobs, setJobs] = useState<Job[]>(initialJobs);
  const [rawProjects, setRawProjects] = useState<Project[]>(initialProjects);
  const [jobAssignmentMap, setJobAssignmentMap] = useState<JobAssignmentMap>(initialJobAssignmentMap);

  // Server props are the authority for this list: every Realtime change
  // triggers a debounced route refresh, and the render below adopts the fresh
  // props. The setters remain for the caller's own-action optimistic echoes
  // (D4: a user's own action reflects instantly).
  const refreshList = useRealtimeRouterRefresh({
    tables: showParkingReasons
      ? ['jobs', 'projects', 'job_assignments', 'work_blockers']
      : ['jobs', 'projects', 'job_assignments'],
  });

  // Adopted during render, never in a mount effect: inside a hydrated Suspense
  // boundary that effect runs at idle priority, its update starves behind a
  // pending route transition, and React then rebases every later functional
  // update into a new array on each render; any effect keyed on that array
  // (the optimistic list once expired its overlay in one) then commits
  // forever.
  const [adoptedProps, setAdoptedProps] = useState({
    initialJobs,
    initialProjects,
    initialJobAssignmentMap,
  });
  const jobsChanged = initialJobs !== adoptedProps.initialJobs;
  const projectsChanged = initialProjects !== adoptedProps.initialProjects;
  const assignmentsChanged = initialJobAssignmentMap !== adoptedProps.initialJobAssignmentMap;
  if (jobsChanged || projectsChanged || assignmentsChanged) {
    setAdoptedProps({ initialJobs, initialProjects, initialJobAssignmentMap });
    if (jobsChanged) setJobs(initialJobs);
    if (projectsChanged) setRawProjects(initialProjects);
    if (assignmentsChanged) setJobAssignmentMap(initialJobAssignmentMap);
  }

  // The counts stay the server's: this list can hold only some of a project's jobs. A project the
  // user just created has none until the next route render.
  const projects = useMemo<ProjectWithDetails[]>(() => {
    const served = new Map(initialProjects.map((project) => [project.id, project]));
    return rawProjects.map((project) => ({
      jobCount: 0,
      completedJobCount: 0,
      inProgressJobCount: 0,
      parkedJobCount: 0,
      ...served.get(project.id),
      ...project,
      // No list view prints this object; the customer name comes from the client map.
      client: null,
    }));
  }, [rawProjects, initialProjects]);

  return {
    jobs,
    setJobs,
    rawProjects,
    setRawProjects,
    projects,
    jobAssignmentMap,
    setJobAssignmentMap,
    /** For an own save whose response does not bring the list again. */
    refreshList,
  };
}
