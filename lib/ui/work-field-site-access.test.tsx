import { expect, test } from 'bun:test';
import { isValidElement } from 'react';

import { fieldSiteAccessSlots } from '@/components/auftraege/work-pack/field-site-access';
import { FieldSiteAccessButton } from '@/components/auftraege/work-pack/field-site-access-proposal';
import type { FieldSiteAccess, JobSiteAccessProposal } from '@/lib/site-access-proposals/types';

function buttonProps(access: FieldSiteAccess) {
  const { action } = fieldSiteAccessSlots('job', access);
  if (!isValidElement(action) || action.type !== FieldSiteAccessButton) {
    throw new Error('The access slot must carry the proposal button.');
  }
  return action.props;
}

const proposal: JobSiteAccessProposal = {
  id: 'proposal',
  proposedAt: '2026-12-10T12:00:00Z',
  status: 'open',
  proposedByMe: true,
  values: { contactName: '', contactPhone: '', contactNote: '', accessNotes: 'Seitentür' },
  decidedAt: null,
  rejectionReason: null,
};

test('a missing or unreadable access proposal sends neither notice nor prefill to the button', () => {
  for (const access of [{ siteId: 'site' }, { siteId: 'site', failed: true }] as const) {
    const props = buttonProps(access);
    expect(props).toMatchObject({ jobId: 'job', siteId: 'site', stateKey: '', label: 'Zugang korrigieren' });
    expect(props).not.toHaveProperty('notice');
    expect(props).not.toHaveProperty('ownOpenValues');
  }
});

test('only the open proposal with returned values prefills the form, and every proposal identifies its revision', () => {
  const own = buttonProps({ siteId: 'site', proposal });
  expect(own).toHaveProperty('ownOpenValues', proposal.values);
  expect(own).toHaveProperty('notice', expect.stringContaining('Dein Hinweis'));
  expect(own).toHaveProperty('stateKey', `proposal:open:${proposal.proposedAt}`);
  const team = buttonProps({ siteId: 'site', proposal: { ...proposal, proposedByMe: false, values: null } });
  expect(team).not.toHaveProperty('ownOpenValues');
  expect(team).toHaveProperty('notice', expect.stringContaining('aus deinem Team'));
  expect(team).toHaveProperty('stateKey', `proposal:open:${proposal.proposedAt}`);

  for (const status of ['accepted', 'rejected'] as const) {
    const decided = buttonProps({
      siteId: 'site',
      proposal: { ...proposal, status, rejectionReason: 'Falsche Tür' },
    });
    expect(decided).not.toHaveProperty('ownOpenValues');
    expect(decided).toHaveProperty('stateKey', `proposal:${status}:${proposal.proposedAt}`);
    expect(decided).toHaveProperty(
      'notice',
      expect.stringContaining(status === 'accepted' ? 'Zugang übernommen.' : 'nicht übernommen: Falsche Tür'),
    );
  }
});
