import { useEffect, useState } from 'react';
import { useLiveAuftraegeData } from '@/hooks/use-live-auftraege-data';
import { useOptimisticList } from '@/hooks/use-optimistic-list';
import type { Job, ProjectWithDetails } from '@/lib/jobs/types';
import { HydratedPage, hydratePage } from '../hydration-boundaries';
import { mountHydration } from '../mount-fixture';

const serverJobs: Job[] = [];
const serverProjects: ProjectWithDetails[] = [];
const serverAssignments: Record<string, string[]> = {};

// The Aufträge list's data owner and optimistic overlay, as `AuftraegeContent` composes them.
function AuftraegeList(): React.JSX.Element {
  const { projects, setRawProjects } = useLiveAuftraegeData({
    initialJobs: serverJobs,
    initialProjects: serverProjects,
    initialJobAssignmentMap: serverAssignments,
  });
  const overlay = useOptimisticList({
    items: projects,
    getId: (project) => project.id,
    placement: { strategy: 'no-inserts' },
  });
  const [echoed, setEchoed] = useState(false);
  useEffect(() => {
    // An own action echoes into the rows through a functional update.
    window.hydrationContract = {
      change: () => {
        setEchoed(true);
        setRawProjects((current) => [...current]);
      },
    };
  }, [setRawProjects]);
  return (
    <output aria-label="Eigene Änderung">
      {echoed ? `übernommen, ${overlay.items.length} Projekte` : 'keine'}
    </output>
  );
}

function AuftraegePage(): React.JSX.Element {
  return (
    <HydratedPage>
      <AuftraegeList />
    </HydratedPage>
  );
}

mountHydration((root) => hydratePage(root, <AuftraegePage />));
