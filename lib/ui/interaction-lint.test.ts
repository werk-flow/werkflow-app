// Rule test: a dialog's download must render a shell on the first open.
import { expect, test } from 'bun:test';
import { createProbeLinter } from '../../eslint-rules/probe-linter.mjs';

const linter = createProbeLinter();
test('lazy dialogs use the shared shell, including renamed loader imports', async () => {
  for (const source of [
    "import dynamic from 'next/dynamic'; const EditDialog = dynamic(() => import('./edit'), { loading: () => null });",
    "import deferred from 'next/dynamic'; const EditDialog = deferred(() => import('./edit'));",
    "import { lazy as deferred } from 'react'; const EditDialog = deferred(() => import('./edit'));",
    "import * as React from 'react'; const EditDialog = React.lazy(() => import('./edit'));",
    "import dynamic from 'next/dynamic'; const loadEditor = () => import('./edit-dialog'); const Edit = dynamic(loadEditor, { loading: () => null });",
    "import dynamic from 'next/dynamic'; const loader = () => import('./edit-dialog'); const alias = loader; const Edit = dynamic(alias);",
    "import dynamic from 'next/dynamic'; const Overlay = dynamic(() => import('./edit-dialog'));",
    "import dynamic from 'next/dynamic'; export default dynamic(() => import('./edit-dialog'));",
    "import React, { lazy } from 'react'; const EditDialog = React.memo(lazy(() => import('./edit')));",
    "import * as React from 'react'; const EditDialog = React['lazy'](() => import('./edit'));",
  ]) {
    const results = await linter.lintText(source, { filePath: 'components/probe.tsx' });
    expect(
      results
        .flatMap((result) => result.messages)
        .some((message) => message.ruleId === 'interaction/lazy-dialog-shell'),
    ).toBe(true);
  }
  const results = await linter.lintText(
    "import { lazyDialog } from '@/components/shared/lazy-dialog'; const EditDialog = lazyDialog(() => import('./edit'));",
    { filePath: 'components/probe.tsx' },
  );
  expect(
    results
      .flatMap((result) => result.messages)
      .filter((message) => message.ruleId === 'interaction/lazy-dialog-shell'),
  ).toEqual([]);
});

test('a local function shadowing a loader is not a lazy import', async () => {
  const results = await linter.lintText(
    "import dynamic from 'next/dynamic'; function local(dynamic) { const EditDialog = dynamic(); return EditDialog; }",
    { filePath: 'components/probe.tsx' },
  );
  expect(
    results
      .flatMap((result) => result.messages)
      .filter((message) => message.ruleId === 'interaction/lazy-dialog-shell'),
  ).toEqual([]);
});

test('a lazy section inside a dialog keeps its own region skeleton', async () => {
  const results = await linter.lintText(
    "import dynamic from 'next/dynamic'; const CorrectionTimelineSection = dynamic(() => import('./time-correction-dialog-timeline-section').then(mod => mod.CorrectionTimelineSection), { loading: () => <Skeleton /> });",
    { filePath: 'components/probe.tsx' },
  );
  expect(
    results
      .flatMap((result) => result.messages)
      .filter((message) => message.ruleId === 'interaction/lazy-dialog-shell'),
  ).toEqual([]);
});
