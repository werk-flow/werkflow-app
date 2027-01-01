import { expect, test } from 'bun:test';
import { updateProjectArgumentsSchema } from '@/lib/projects/action-schemas';
import { editProjectUpdateInput } from './edit-work-input';

const projectId = '90000000-0000-4000-8000-000000000001';
const clientId = '70000000-0000-4000-8000-000000000001';
const siteId = '80000000-0000-4000-8000-000000000001';
const opened = {
  name: 'North',
  description: ' Pump ',
  clientId,
  siteId,
  contactId: null,
  projectNumber: 'P-1',
  plannedStartDate: '2027-01-02',
  plannedEndDate: null,
};
const draft = {
  ...opened,
  description: 'Pump',
  contactId: '',
  plannedStartDate: new Date(2027, 0, 2),
  plannedEndDate: undefined,
};

test('a project edit omits untouched fields and pairs cleared values with what the form showed', () => {
  expect(editProjectUpdateInput(opened, draft)).toBeNull();
  const input = editProjectUpdateInput(opened, {
    ...draft,
    name: ' South ',
    description: '',
    projectNumber: '',
    plannedStartDate: undefined,
    plannedEndDate: new Date(2027, 0, 3),
  });
  expect(input).toEqual({
    name: 'South',
    description: '',
    projectNumber: '',
    plannedStartDate: '',
    plannedEndDate: '2027-01-03',
    expected: {
      name: 'North',
      description: ' Pump ',
      projectNumber: 'P-1',
      plannedStartDate: '2027-01-02',
      plannedEndDate: null,
    },
  });
  expect(updateProjectArgumentsSchema.safeParse({ projectId, input }).success).toBe(true);
});

test('a site or contact edit compares the customer and a customer edit compares all three', () => {
  const contactId = '80000000-0000-4000-8000-000000000002';
  const site = editProjectUpdateInput(opened, { ...draft, siteId: '' });
  const contact = editProjectUpdateInput(opened, { ...draft, contactId });
  const client = editProjectUpdateInput(opened, { ...draft, clientId: 'none', siteId: '' });
  expect(site).toEqual({ siteId: '', expected: { clientId, siteId } });
  expect(contact).toEqual({ contactId, expected: { clientId, contactId: null } });
  expect(client).toEqual({ clientId: '', siteId: '', expected: { clientId, siteId, contactId: null } });
  for (const input of [site, contact, client]) {
    expect(updateProjectArgumentsSchema.safeParse({ projectId, input }).success).toBe(true);
  }
});
