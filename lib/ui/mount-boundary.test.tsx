// Rule test: fallback observation adds no layout elements and tags only its own skeletons.
import { expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { MountFallback } from '@/components/shared/mount-boundary';
import { Skeleton } from '@/components/ui/skeleton';

test('fallbacks preserve DOM structure, including an empty fallback, and source-tag their skeletons', () => {
  for (const source of ['server', 'code', 'route'] as const) {
    expect(
      renderToStaticMarkup(
        <MountFallback source={source}>
          <div>Bereich</div>
        </MountFallback>,
      ),
    ).toBe('<div>Bereich</div>');
    expect(renderToStaticMarkup(<MountFallback source={source}>{null}</MountFallback>)).toBe('');
    const html = renderToStaticMarkup(
      <>
        <MountFallback source={source}>
          <Skeleton />
        </MountFallback>
        <Skeleton />
      </>,
    );
    expect(html.match(/data-fallback-source=/g)).toHaveLength(1);
    expect(html).toContain(`data-fallback-source="${source}"`);
  }
});
