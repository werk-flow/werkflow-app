import type { ReactElement } from 'react';

import { JOIN_HEAD } from '@/components/onboarding/onboarding-words';
import { StandaloneForm } from '@/components/shared/standalone-form';
import type { OwnJoinRequest } from '@/lib/org/types';

import { JoinOrganizationForm } from './join-organization-form';

/** The page's content without its guards, so the component contracts mount it. */
export function JoinOrganizationScreen({ request }: { request: OwnJoinRequest | null }): ReactElement {
  return (
    <StandaloneForm title={JOIN_HEAD.title} description={JOIN_HEAD.lead}>
      <JoinOrganizationForm
        key={request ? `${request.id}:${request.status}` : 'none'}
        pendingRequest={request?.status === 'pending' ? request : null}
        declinedBy={request?.status === 'declined' ? request.organizationName : null}
      />
    </StandaloneForm>
  );
}
