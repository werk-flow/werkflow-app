import { expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';

import { fieldVisit } from '@/components/auftraege/work-pack/field-work-pack-overview';
import { projectFieldWorkPackJob } from '@/lib/jobs/field-work-pack';
import { job } from '../../tests/ui-contracts/edit-job-boundaries';

const visit = {
  ...projectFieldWorkPackJob(job),
  siteAddress: 'Mühlenweg 7 / Hof #2',
  customerName: 'Familie Muster',
  customerPhone: '030 555 0142',
  contactName: 'Anne Muster',
  contactPhone: null,
  jobNumber: 'AUF-0122',
};

test('the route names and encodes the whole address before the call to the reachable customer', () => {
  const { quick, contact } = fieldVisit(visit, [], undefined);
  const links = renderToStaticMarkup(quick);
  expect(links).toContain('aria-label="Navigation zu Mühlenweg 7 / Hof #2 öffnen"');
  expect(links).toMatch(/href="geo:0,0\?q=M%C3%BChlenweg%207%20%2F%20Hof%20%232".*href="tel:0305550142"/);
  expect(links).toContain('aria-label="Familie Muster anrufen"');
  expect(renderToStaticMarkup(contact)).toMatch(/href="tel:0305550142".*href="#auftrag"[^>]*>AUF-0122</);
});

test('missing visit targets leave the contact visible without quick actions or an empty reference', () => {
  const { quick, contact } = fieldVisit(
    { ...visit, siteAddress: null, customerPhone: null, jobNumber: null },
    [],
    undefined,
  );
  expect(renderToStaticMarkup(quick)).toBe('');
  const facts = renderToStaticMarkup(contact);
  expect(facts).toContain('Anne Muster');
  expect(facts).toContain('Familie Muster');
  expect(facts).not.toContain('href=');
});
