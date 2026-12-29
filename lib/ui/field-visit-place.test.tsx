import { expect, test } from 'bun:test';
import { AppRouterContext } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import { renderToStaticMarkup } from 'react-dom/server';

import { fieldSiteAccessSlots } from '@/components/auftraege/work-pack/field-site-access';
import { fieldVisit } from '@/components/auftraege/work-pack/field-work-pack-overview';
import { BannerProvider } from '@/components/ui/banner';
import { projectFieldWorkPackJob } from '@/lib/jobs/field-work-pack';
import { inertRouter } from '@/lib/testing/inert-router';
import { job } from '../../tests/ui-contracts/edit-job-boundaries';

const visit = {
  ...projectFieldWorkPackJob(job),
  siteAddress: 'Testweg 3',
  siteName: 'Hinterhaus',
  accessNotes: 'Seiteneingang\nBitte klingeln',
};

test('a failed proposal read keeps each site fact before its action and offers retry last', () => {
  const slots = fieldSiteAccessSlots(job.id, { siteId: 'site', failed: true });
  const { place } = fieldVisit(visit, [], slots);
  const html = renderToStaticMarkup(
    <AppRouterContext.Provider value={inertRouter}>
      <BannerProvider>{place}</BannerProvider>
    </AppRouterContext.Provider>,
  );
  expect(html.replaceAll('\n', ' ')).toMatch(
    /Testweg 3.*Hinterhaus.*Adresse kopieren.*Zugang: .*Seiteneingang Bitte klingeln.*Zugang korrigieren.*Erneut versuchen/,
  );
});

test('a named site without an address keeps its fallback and offers neither copy nor route', () => {
  const { place, quick } = fieldVisit({ ...visit, siteAddress: null, accessNotes: null }, [], undefined);
  const html = renderToStaticMarkup(
    <AppRouterContext.Provider value={inertRouter}>{place}</AppRouterContext.Provider>,
  );
  expect(html).toContain('Keine Adresse hinterlegt');
  expect(html).toContain(visit.siteName);
  expect(html).not.toContain('Adresse kopieren');
  expect(html).not.toContain('Zugang');
  expect(renderToStaticMarkup(quick)).not.toContain('geo:');
});

test('the visible call link can wrap all of a long phone entry while dialling only the first number', () => {
  const phone = '030 555 0103 oder 030 555 0104 (Büro vormittags)';
  const { contact } = fieldVisit({ ...visit, contactPhone: phone }, [], undefined);
  const html = renderToStaticMarkup(contact);
  expect(html).toContain('href="tel:0305550103"');
  expect(html).toContain(`>${phone}</a>`);
  expect(html).toMatch(/<a [^>]*whitespace-normal[^>]*><svg [^>]*text-muted-foreground/);
});
