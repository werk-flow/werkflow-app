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

test('an empty selection removes the bar and a failed read offers retry and clear', () => {
  expect(render({ kind: 'empty' })).toBe('');
  expect(render({ kind: 'ready', count: 0, actions })).toBe('');
  const failed = render({ kind: 'failed', count: 2, retry: () => undefined });
  expect(failed).toContain('role="alert"');
  expect(failed).toContain('aria-label="Erneut versuchen"');
  expect(failed).toContain('aria-label="Auswahl aufheben"');
});
