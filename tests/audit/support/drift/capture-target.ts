import { LAYOUTS } from '../../../../lib/testing/drift/layouts';
import { SCREEN_TABLE } from '../../../../lib/testing/drift/screen-table';

export type Capture = { id: string; view: 'page' | 'dialog' };

/** What a capture of a screen is held to. Apart from check.ts, for a contract proves it without the runner. */
export function captureTarget(screen: string, capture?: Capture) {
  const row = SCREEN_TABLE[screen];
  if (!row) throw new Error(`${screen} has no row in lib/testing/drift/screen-table.ts.`);
  // A dialog opened from a list has its own root. A registered layer keeps its own layout.
  const registered = LAYOUTS[screen];
  const dialog = capture?.view === 'dialog' && registered?.scope !== 'layer';
  const layout = dialog ? undefined : registered;
  const pattern = dialog ? 'dialog' : (layout?.pattern ?? row.pattern);
  const scope = dialog ? 'layer' : (layout?.scope ?? 'main');
  return { row, layout, pattern, scope } as const;
}
