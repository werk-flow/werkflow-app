import 'server-only';

import { isAiReleasedFor } from '@/lib/ai/release-gate';
import type { AiSubject } from '@/lib/ai/subject';
import type { OrgRole } from '@/lib/roles';
import { KiPanelButton } from './ki-panel-button';

/**
 * The page's WerkFlow KI button for its object as a `kiPanel` prop, rendered on
 * the server and only for a released organization, like the sidebar entry: every
 * other organization's page payload carries none of it, not even the key.
 */
export function kiPanelProps(
  organizationId: string,
  userId: string,
  role: OrgRole,
  subject: AiSubject,
): { kiPanel?: React.JSX.Element } {
  return isAiReleasedFor(organizationId)
    ? {
        kiPanel: (
          <KiPanelButton organizationId={organizationId} userId={userId} role={role} subject={subject} />
        ),
      }
    : {};
}
