import { expect, test } from 'bun:test';
import { clearFalseUploaders, customerActorLabel, customerUploaderLabel } from './customer-document';

const MEMBER = '30000000-0000-4000-8000-000000000001';
const photo = {
  id: 'photo',
  metadata: { photoCaseId: 'case', documentId: 'photo' },
  currentVersionNumber: 1,
};

test('the library names the customer for the photo they sent, and no customer for a later version, a copy and every other file', () => {
  expect(customerUploaderLabel(photo)).toBe('Vom Kunden');
  for (const other of [
    { ...photo, currentVersionNumber: 2 },
    // A copy, whether its original still stands or was deleted for good.
    { ...photo, id: 'copy' },
    { ...photo, metadata: {} },
    { ...photo, metadata: null },
  ])
    expect(customerUploaderLabel(other)).toBeNull();
});

test("the history names the customer for the photo's arrival only", () => {
  expect(customerActorLabel({ source: 'photo_case' })).toBe('Vom Kunden');
  for (const other of [{}, null, { source: 'upload' }]) expect(customerActorLabel(other)).toBeNull();
});

test('the export names no member as the uploader of a photo a customer sent', () => {
  const row = {
    metadata: photo.metadata,
    copied_from_document_id: null,
    current_version_number: 1,
    uploaded_by: MEMBER,
  };
  const documents: Record<string, unknown>[] = [
    { ...row, id: 'photo' },
    {
      ...row,
      id: 'renewed',
      metadata: { ...photo.metadata, documentId: 'renewed' },
      current_version_number: 2,
    },
    { ...row, id: 'copy', copied_from_document_id: 'photo' },
    { ...row, id: 'orphaned copy' },
    { ...row, id: 'letter', metadata: {} },
  ];
  const versions: Record<string, unknown>[] = [
    { document_id: 'renewed', version_number: 1, uploaded_by: MEMBER },
    { document_id: 'letter', version_number: 1, uploaded_by: MEMBER },
  ];
  clearFalseUploaders(documents, versions);
  expect(documents.map(({ uploaded_by }) => uploaded_by)).toEqual([null, MEMBER, MEMBER, MEMBER, MEMBER]);
  expect(versions.map(({ uploaded_by }) => uploaded_by)).toEqual([null, MEMBER]);
});
