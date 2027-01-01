import { expect, test } from 'bun:test';

import AppPageError from '@/app/(app)/error';
import RenderErrorPage from '@/app/error';
import { SectionError } from '@/components/ui/section-error';
import { SectionErrorView } from '@/components/ui/section-error-view';
import { field, renderTree } from '@/lib/testing/fixtures/page-render';

// Rule test: the retry of a failed page reads the route again. Next's `reset`
// only re-renders the payload that failed, so a failed server read stayed
// failed until the user navigated away; `retry` refreshes the route first.

test("app/(app)/error.tsx hands Next's retry to its retry button", async () => {
  const retry = () => {};
  const elements = await renderTree(() => AppPageError({ retry }));
  const failure = elements.find((element) => element.type === SectionError);
  expect(field(failure, 'props', 'onRetry')).toBe(retry);
});

test("app/error.tsx hands Next's retry to its retry button", async () => {
  const retry = () => {};
  const elements = await renderTree(() => RenderErrorPage({ retry }));
  const failure = elements.find((element) => element.type === SectionErrorView);
  expect(field(failure, 'props', 'retry', 'onClick')).toBe(retry);
});
