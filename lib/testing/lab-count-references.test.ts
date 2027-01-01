// Rule test: every required lab step has a reviewed reference at the digest of its measured code.
// check:changed scans lib/testing/gateway-clients.ts
import { resolve } from 'node:path';
import { expect, test } from 'bun:test';

import referenceFile from './lab-count-references.json';
import { labReferenceProblems } from './lab-counts';
import { readLabReferences } from './lab-evidence';
import { parseLabReferences } from './lab-reference-file';
import { LAB_STEPS } from './lab-steps';
import { labDigestProblems } from './reference-digests';

const repositoryRoot = resolve(import.meta.dir, '../..');

test('the reference file has its shape and passes the structural rules', () => {
  const references = parseLabReferences(referenceFile);
  expect(labReferenceProblems(references, LAB_STEPS)).toEqual([]);
});

// A changed lab test, recorder module or workload file orphans its references. Lab
// groups run nightly, so without this test the PR that moves a digest merges green.
test('every required lab step has a reference at its current measurement and workload digest', () => {
  const stored = parseLabReferences(referenceFile);
  const problems = labDigestProblems(repositoryRoot, { stored, carried: readLabReferences() }, LAB_STEPS);
  expect(problems, problems.join('\n')).toEqual([]);
});
