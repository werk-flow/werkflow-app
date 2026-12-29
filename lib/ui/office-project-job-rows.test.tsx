import { expect, test } from 'bun:test';
import { AppRouterContext } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import { renderToStaticMarkup } from 'react-dom/server';
import { ProjectDetailChildJobsCard } from '@/components/auftraege/project-detail/project-detail-child-jobs-card';
import { ActiveJobsContext } from '@/hooks/use-active-jobs';
import { inertRouter } from '@/lib/testing/inert-router';
import { job } from '../../tests/ui-contracts/edit-job-boundaries';

for (const [title, team] of [
  ['Montage', ['Team Nord']],
  [
    'Heizungsanlage im Verwaltungsgebäude und in der Werkstatt erneuern',
    ['Montage Nord', 'Kundendienst West', 'Elektrotechnik Süd'],
  ],
] as const) {
  test(`one office project link keeps the full single-line title and team for ${title}`, () => {
    const row = renderToStaticMarkup(
      <AppRouterContext.Provider value={inertRouter}>
        <ActiveJobsContext.Provider
          value={{ activeJobIds: new Set([job.id]), activeProjectIds: new Set(), isLoading: false }}
        >
          <ProjectDetailChildJobsCard
            jobs={[
              {
                ...job,
                title,
                plannedDate: '2027-01-16',
                plannedTime: '08:30:00',
                executionState: 'in_progress',
                priority: 'hoch',
              },
            ]}
            names={{ [job.id]: [...team] }}
            project={{ id: 'project', projectNumber: 'PRO-2026-007' }}
            isAdminOrManager
            membersFailed={false}
            onAssignJobs={() => undefined}
          />
        </ActiveJobsContext.Provider>
      </AppRouterContext.Provider>,
    );
    const links = row.match(/<a\b[^>]*>[\s\S]*?<\/a>/g);
    expect(links).toHaveLength(1);
    const link = links?.[0];
    const label = `${job.jobNumber} · ${title}`;
    const names = team.join(', ');
    expect(link).toContain('href="/auftraege/projekt/PRO-2026-007/AUF-2026-155"');
    expect(link).toContain(`title="${label} · ${names}"`);
    expect(link).toMatch(/<a [^>]*data-slot="list-row"/);
    expect(link).toContain(`truncate">${label}<`);
    expect(link).toContain(`truncate">${names}<`);
    for (const text of ['16.01.2027', '08:30', 'In Ausführung', 'Hoch', 'data-slot="live-dot"'])
      expect(link).toContain(text);
  });
}
