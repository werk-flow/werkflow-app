// Rule test: the phone and web exclude the same categories as the Data API.
import { expect, test } from 'bun:test';
import { fieldWorkDocumentFilter } from '@/lib/documents/field-access';
import { committedMigrations, latestDatabaseFunctions } from './database-functions';

test('the field document filter and database exclude the same financial categories', () => {
  const filter = fieldWorkDocumentFilter('worker');
  const categories = new Set(filter.match(/(?<=category\.neq\.)\w+/g));
  expect(categories.size).toBeGreaterThan(0);
  const access = latestDatabaseFunctions(committedMigrations()).find(
    (fn) => fn.name === 'app_private.can_access_document',
  );
  const exclusions = Array.from(access?.body.matchAll(/document\.category\s+not in\s*\(([^)]+)\)/g) ?? []);
  expect(exclusions.length).toBeGreaterThan(0);
  for (const [, list] of exclusions) {
    expect(new Set(list?.match(/\w+/g))).toEqual(categories);
  }
});
