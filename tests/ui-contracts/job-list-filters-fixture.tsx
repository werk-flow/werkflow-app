import { AuftraegeContentSkeleton } from '@/components/loading-states/auftraege-content-skeleton';
import {
  AuftraegeCollapsibleSection,
  SecondaryJobListToolbar,
  useJobListFilterSlots,
} from '@/components/auftraege/list/auftraege-list-sections';
import { ActiveJobListFrame, ParkedJump } from '@/components/auftraege/list/job-list-frame';
import { useAuftraegeSections } from '@/components/auftraege/list/use-auftraege-section-query';
import { OrganizationProvider } from '@/components/organization/organization-context';
import { BannerProvider } from '@/components/ui/banner';
import { useListNavigation } from '@/hooks/use-list-navigation';
import { parseJobListQuery, type JobListPages } from '@/lib/jobs/list-page';
import { useSearchParams } from './list-navigation-service-boundaries';

const MEMBERS = [
  { userId: '81000000-0000-4000-8000-000000000001', firstName: 'Kim', lastName: 'Berger', role: 'employee' },
  { userId: '81000000-0000-4000-8000-000000000002', firstName: 'Ute', lastName: 'Lang', role: 'buero' },
] as const;
const COUNTS = { alle: 142, not_started: 115, in_progress: 14, interrupted: 13 };
const PAGE = { entries: [], total: 0, sectionTotal: 0, statusCounts: COUNTS };
const PAGES: JobListPages = { active: PAGE, parked: PAGE, archived: PAGE };

function JobListControls(): React.JSX.Element {
  const navigation = useListNavigation();
  const params = Object.fromEntries(useSearchParams());
  const queries = {
    active: parseJobListQuery(params, 'active'),
    parked: parseJobListQuery(params, 'parked'),
    archived: parseJobListQuery(params, 'archived'),
  };
  const sections = useAuftraegeSections({ queries, pages: PAGES }, navigation);
  const { activeQuery: active, parkedQuery: parked, archivedQuery: archived } = sections;
  const slots = useJobListFilterSlots(active, [...MEMBERS], true);
  return (
    <>
      <ActiveJobListFrame
        titleId="active-title"
        title={<h2 id="active-title">Aktuelle Aufträge und Projekte</h2>}
        refresh={null}
        counts={COUNTS}
        tabs={{ value: sections.activeStatus, onChange: sections.changeActiveStatus }}
        jump={<ParkedJump count={4} onJump={() => undefined} />}
        search={{ value: active.search, onChange: active.changeSearch }}
        {...slots}
        results={{ kind: 'ready', content: <button onClick={active.resetFilters}>Zurücksetzen</button> }}
      />
      <section aria-label="Parkplatz">
        <SecondaryJobListToolbar title="Parkplatz" query={parked} members={[...MEMBERS]} />
      </section>
      <AuftraegeCollapsibleSection
        title="Archiv"
        count={3}
        expanded={sections.archiveOpen}
        onToggle={sections.toggleArchive}
      >
        <SecondaryJobListToolbar title="Archiv" query={archived} members={[...MEMBERS]} />
      </AuftraegeCollapsibleSection>
    </>
  );
}

/** The job list's tabs, search and filters on their real query state; the URL is the route state. */
export function JobListFiltersFixture(): React.JSX.Element {
  return (
    <BannerProvider>
      <main className="p-4">
        <h1>Komponentenverträge</h1>
        <JobListControls />
        <section aria-label="Platzhalter">
          <OrganizationProvider
            initialMemberships={[]}
            initialActiveOrgId={null}
            initialActiveOrgCookieNeedsSync={false}
          >
            <AuftraegeContentSkeleton />
          </OrganizationProvider>
        </section>
      </main>
    </BannerProvider>
  );
}
