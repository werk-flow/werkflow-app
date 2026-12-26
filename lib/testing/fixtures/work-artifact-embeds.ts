// The in-memory database has no joins. This gives its rows the embeds the
// Arbeitsnachweis and checklist checks read, derived from the seeded rows at
// each read: the caller's assignments on a job or project of the organization,
// and an artifact's current revision. Call it again after replacing a table's
// rows. postgrest-rounds.ts answers the real queries, filters included.
import { CALLER_ID, tableRows, type ActionWorld } from './action-boundary-world';

type Row = Record<string, unknown>;

export function embedWorkAccess(world: ActionWorld): void {
  const find = (table: string, id: unknown, organizationId: unknown): Row | null =>
    tableRows(world, table).find((row) => row.id === id && row.organization_id === organizationId) ?? null;
  const assignmentsOn = (job: Row): Row[] =>
    tableRows(world, 'job_assignments').filter(
      (row) =>
        row.job_id === job.id && row.organization_id === job.organization_id && row.user_id === CALLER_ID,
    );
  const jobAccess = (job: Row | null) =>
    job && { organization_id: job.organization_id, assigned: assignmentsOn(job) };
  const projectAccess = (project: Row | null) =>
    project && {
      organization_id: project.organization_id,
      assigned: tableRows(world, 'jobs')
        .filter((job) => job.project_id === project.id && job.organization_id === project.organization_id)
        .filter((job) => assignmentsOn(job).length > 0)
        .map(({ id, organization_id }) => ({
          id,
          organization_id,
          'job_assignments.user_id': CALLER_ID,
        })),
    };
  const embed = (table: string, name: string, read: (row: Row) => unknown) => {
    for (const row of tableRows(world, table))
      Object.defineProperty(row, name, { configurable: true, enumerable: true, get: () => read(row) });
  };
  embed('jobs', 'assigned', assignmentsOn);
  embed('projects', 'assigned', (project) => projectAccess(project)?.assigned);
  embed('work_artifacts', 'job', (row) => jobAccess(find('jobs', row.job_id, row.organization_id)));
  embed('work_artifacts', 'project', (row) =>
    projectAccess(find('projects', row.project_id, row.organization_id)),
  );
  embed('work_artifacts', 'currentRevision', (row) =>
    find('work_artifact_revisions', row.current_revision_id, row.organization_id),
  );
  embed('job_instruction_items', 'jobs', (row) => {
    const job = find('jobs', row.job_id, row.organization_id);
    return job && { job_assignments: assignmentsOn(job) };
  });
}
