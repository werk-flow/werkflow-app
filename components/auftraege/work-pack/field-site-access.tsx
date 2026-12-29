import type { ReactNode } from 'react';

import { StatusPill } from '@/components/ui/badge';
import type { FieldSiteAccess, JobSiteAccessProposal } from '@/lib/site-access-proposals/types';
import { formatGermanDate } from '@/lib/utils';
import { FieldSiteAccessButton, FieldSiteAccessReadError } from './field-site-access-proposal';

/**
 * Where the field work pack places the access proposal: `action` sits on the
 * Einsatzort's label line and takes no height of its own, because the
 * worker's primary next action must stay on the first screen
 * (tests/audit/wave-2/p1-16.spec.ts); `readError` follows the access notes.
 */
export type FieldSiteAccessSlots = { action: ReactNode; readError?: ReactNode };

/**
 * The field worker's access proposal on the job's Einsatzort: one button that
 * shows what became of the latest proposal and opens the form with its
 * details. The state renders on the server, so the job page's client code
 * carries only the button (lab.field.cold-start). The proposal changes
 * nothing at the Einsatzort until the office accepts it.
 */
export function fieldSiteAccessSlots(jobId: string, access: FieldSiteAccess): FieldSiteAccessSlots {
  const action = siteAccessButton(jobId, access);
  return access.failed ? { action, readError: <FieldSiteAccessReadError /> } : { action };
}

/** Keep unused notice and prefill props out of the field page's payload. */
function siteAccessButton(jobId: string, { siteId, proposal }: FieldSiteAccess) {
  if (!proposal) {
    return (
      <FieldSiteAccessButton jobId={jobId} siteId={siteId} label="Zugang korrigieren" stateKey="">
        {null}
      </FieldSiteAccessButton>
    );
  }
  const status = PROPOSAL_LABELS[proposal.status];
  const label = `Zugang korrigieren (${status})`;
  // Changes with every sent or decided proposal, so the button's save can wait for it.
  const stateKey = `${proposal.id}:${proposal.status}:${proposal.proposedAt}`;
  const notice = proposalNotice(proposal);
  const badge = (
    <StatusPill domain="siteAccessProposal" state={proposal.status}>
      {status}
    </StatusPill>
  );
  return proposal.status === 'open' && proposal.values ? (
    <FieldSiteAccessButton
      jobId={jobId}
      siteId={siteId}
      label={label}
      stateKey={stateKey}
      notice={notice}
      ownOpenValues={proposal.values}
    >
      {badge}
    </FieldSiteAccessButton>
  ) : (
    <FieldSiteAccessButton jobId={jobId} siteId={siteId} label={label} stateKey={stateKey} notice={notice}>
      {badge}
    </FieldSiteAccessButton>
  );
}

const PROPOSAL_LABELS = {
  open: 'Hinweis beim Büro',
  accepted: 'Hinweis übernommen',
  rejected: 'Hinweis abgelehnt',
} as const;

/** What the form says above its fields about the latest proposal. */
function proposalNotice(proposal: JobSiteAccessProposal): string {
  if (proposal.status === 'open') {
    return proposal.proposedByMe
      ? 'Dein Hinweis liegt beim Büro. Was du jetzt sendest, ersetzt ihn.'
      : 'Ein Hinweis aus deinem Team liegt beim Büro. Was du jetzt sendest, ersetzt ihn.';
  }
  const decidedOn = proposal.decidedAt ? ` am ${formatGermanDate(proposal.decidedAt)}` : '';
  if (proposal.status === 'accepted')
    return `Das Büro hat den letzten Hinweis zum Zugang${decidedOn} übernommen.`;
  return `Das Büro hat den letzten Hinweis zum Zugang${decidedOn} nicht übernommen${
    proposal.rejectionReason ? `: ${proposal.rejectionReason}` : '.'
  }`;
}
