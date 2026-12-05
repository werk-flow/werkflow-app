// Rule test: tracked text files are free of unresolved merge-conflict markers.
// check:changed scans **/*
import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { trackedFiles } from '../testing/runner/tracked-files';
import { repositoryRoot } from './product-sources';

const CONFLICT_MARKER = /^(?:<{7}|>{7})(?: |$)/;
const BINARY_PROBE_BYTES = 8 * 1024;

function conflictMarkerLocations(file: string, text: string): string[] {
  const locations: string[] = [];
  for (const [index, line] of text.split(/\r?\n/).entries()) {
    if (CONFLICT_MARKER.test(line)) locations.push(`${file}:${index + 1}`);
  }
  return locations;
}

test('tracked text files have no merge-conflict markers', () => {
  const locations = trackedFiles(repositoryRoot).flatMap((file) => {
    const bytes = readFileSync(resolve(repositoryRoot, file));
    if (bytes.subarray(0, BINARY_PROBE_BYTES).includes(0)) return [];
    return conflictMarkerLocations(file, bytes.toString('utf8'));
  });
  expect(locations, `Resolve merge-conflict markers in:\n${locations.join('\n')}`).toEqual([]);
});

test('reports labeled and bare conflict markers with their line numbers', () => {
  const text = ['<<<<<<< HEAD', 'Left', '=======', 'Right', '>>>>>>> branch', '<<<<<<<', '>>>>>>>'].join(
    '\r\n',
  );
  expect(conflictMarkerLocations('spec.md', text)).toEqual([
    'spec.md:1',
    'spec.md:5',
    'spec.md:6',
    'spec.md:7',
  ]);
});

test('accepts a Setext heading and text that only resembles a marker', () => {
  const text = ['Heading', '=======', ' <<<<<<< HEAD', '>>>>>>>>> branch', '<<<<<<<example'].join('\n');
  expect(conflictMarkerLocations('spec.md', text)).toEqual([]);
});
