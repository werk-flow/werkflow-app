import { expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  InheritedJobMaterialGroups,
  ProjectMaterialTotals,
} from '@/components/inventar/project-material-sections';
import type { JobMaterialLine } from '@/lib/inventory/types';

const line: JobMaterialLine = {
  id: 'line',
  jobId: 'job',
  projectId: null,
  itemId: 'valve',
  itemName: 'Heizkörperventil',
  itemType: 'material',
  unit: 'piece',
  categoryName: null,
  preferredLocationId: null,
  preferredLocationName: null,
  plannedQuantity: 4,
  takenQuantity: 3,
  usedQuantity: 1,
  returnedQuantity: 1,
  billableQuantity: 1,
  isBillable: true,
  isUnplanned: false,
  status: 'taken',
  notes: 'Für das Bad',
  availableQuantity: 0,
  reservations: [],
  reservationShortened: false,
  stockByPlace: [],
};

test('a project inherits booked facts without job commands and keeps billing figures in the office', () => {
  const groups = [{ jobId: 'job', jobNumber: 'A-7', jobTitle: 'Heizkörper prüfen', lines: [line] }];
  for (const isAdminOrManager of [true, false]) {
    const inherited = renderToStaticMarkup(
      <InheritedJobMaterialGroups groups={groups} locations={[]} isAdminOrManager={isAdminOrManager} />,
    );
    const totals = renderToStaticMarkup(
      <ProjectMaterialTotals totals={[line]} isAdminOrManager={isAdminOrManager} />,
    );
    expect(inherited).toContain('Für das Bad');
    expect(totals).toContain('Bedarf 4 Stück');
    for (const section of [inherited, totals]) {
      expect(section).not.toContain('<button');
      expect(section).toContain(
        '3 Stück entnommen · 1 Stück verbraucht · 1 Stück zurück · 1 Stück noch offen',
      );
      expect(section.includes('Abrechenbar 1 Stück')).toBe(isAdminOrManager);
    }
  }
});
