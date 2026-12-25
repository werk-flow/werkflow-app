import { expect, mock, test } from 'bun:test';
import { customerActorLabel, customerUploaderLabel } from './customer-document';

mock.module('server-only', () => ({}));
const { withoutFalseUploader } = await import('@/lib/org-export/data-part');

const MEMBER = '30000000-0000-4000-8000-000000000001';
const photo = { metadata: { photoCaseId: 'case' }, copiedFromDocumentId: null, currentVersionNumber: 1 };

test('the library names the customer for the photo they sent, and no customer for a later version, a copy and every other file', () => {
  expect(customerUploaderLabel(photo)).toBe('Vom Kunden');
  for (const other of [
    { ...photo, currentVersionNumber: 2 },
    { ...photo, copiedFromDocumentId: 'original' },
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
    { ...row, id: 'renewed', current_version_number: 2 },
    { ...row, id: 'copy', copied_from_document_id: 'photo' },
    { ...row, id: 'letter', metadata: {} },
  ];
  const versions: Record<string, unknown>[] = [
    { document_id: 'renewed', version_number: 1, uploaded_by: MEMBER },
    { document_id: 'letter', version_number: 1, uploaded_by: MEMBER },
  ];
  withoutFalseUploader(
    new Map([['documents', documents] as const, ['document_versions', versions] as const]),
  );
  expect(documents.map(({ uploaded_by }) => uploaded_by)).toEqual([null, MEMBER, MEMBER, MEMBER]);
  expect(versions.map(({ uploaded_by }) => uploaded_by)).toEqual([null, MEMBER]);
});
