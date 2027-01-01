import { expect, test } from 'bun:test';
import { Copy } from 'lucide-react';
import type { ComponentProps } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { BulkBar } from '@/components/shared/bulk-bar';

function render(state: ComponentProps<typeof BulkBar>['state']) {
  return renderToStaticMarkup(
    <BulkBar label="Ausgewählte Dokumente" state={state} onClear={() => undefined} />,
  );
}

const actions = [{ label: 'Kopieren', icon: Copy, onClick: () => undefined }];

test('the selection and its placeholder keep count, actions and clear in order', () => {
  for (const kind of ['ready', 'loading'] as const) {
    const bar = render({ kind, count: 2, actions });
    expect(bar).toContain('data-pattern="bulk-bar"');
    expect(bar).toContain('aria-label="Ausgewählte Dokumente"');
    expect(Array.from(bar.matchAll(/data-pattern-region="([^"]+)"/g), (match) => match[1])).toEqual([
      'count',
      'actions',
      'clear',
    ]);
    expect(bar).toContain('2 ausgewählt');
    expect(bar).toContain('aria-label="Kopieren"');
    expect(bar.includes('aria-busy="true"')).toBe(kind === 'loading');
    expect(bar.includes('data-slot="skeleton"')).toBe(kind === 'loading');
  }
});

test('an empty selection removes the bar and a failed read offers retry and clear', () => {
  expect(render({ kind: 'empty' })).toBe('');
  expect(render({ kind: 'ready', count: 0, actions })).toBe('');
  const failed = render({ kind: 'failed', count: 2, retry: () => undefined });
  expect(failed).toContain('role="alert"');
  expect(failed).toContain('aria-label="Erneut versuchen"');
  expect(failed).toContain('aria-label="Auswahl aufheben"');
});
