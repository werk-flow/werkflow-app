import type { ReactElement } from 'react';

import CreateOrganizationLoading from './create-organization/loading';
import JoinOrganizationLoading from './join-organization/loading';
import { LoadingBySegment } from './loading-by-segment';
import PrestartTasksLoading from './meine-aufgaben/loading';
import OnboardingStartLoading from './start/loading';

/** While the guard decides, the route's own loading page stands where the route will draw it. */
export function GuardLoading(): ReactElement {
  return (
    <LoadingBySegment
      pages={{
        'create-organization': <CreateOrganizationLoading />,
        'join-organization': <JoinOrganizationLoading />,
        'meine-aufgaben': <PrestartTasksLoading />,
      }}
      fallback={<OnboardingStartLoading />}
    />
  );
}
