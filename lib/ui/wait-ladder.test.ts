// check:changed scans hooks/use-server-action.ts app/globals.css components/ui/spinner.tsx
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { startWaitLine, type WaitSchedule } from '@/lib/ui/wait-ladder';

const WAIT_LINE_AFTER_MS = 5000;

/** A fake clock: `advance` runs every callback that is due. */
function fakeClock() {
  let now = 0;
  const due: { at: number; callback: () => void; cancelled: boolean }[] = [];
  const schedule: WaitSchedule = (callback, ms) => {
    const entry = { at: now + ms, callback, cancelled: false };
    due.push(entry);
    return () => {
      entry.cancelled = true;
    };
  };
  const advance = (ms: number) => {
    now += ms;
    for (const entry of due) {
      if (!entry.cancelled && entry.at <= now) {
        entry.cancelled = true;
        entry.callback();
      }
    }
  };
  return { schedule, advance };
}

function recorder() {
  const events: string[] = [];
  const show = () => {
    events.push('shown');
    return () => events.push('hidden');
  };
  return { events, show };
}

describe('wait ladder', () => {
  test('an action that answers within five seconds never shows the wait line', () => {
    const clock = fakeClock();
    const { events, show } = recorder();
    const end = startWaitLine(show, clock.schedule);
    clock.advance(WAIT_LINE_AFTER_MS - 1);
    end();
    clock.advance(WAIT_LINE_AFTER_MS);
    expect(events).toEqual([]);
  });

  test('past five seconds the line says what is happening, and the answer removes it', () => {
    const clock = fakeClock();
    const { events, show } = recorder();
    const end = startWaitLine(show, clock.schedule);
    clock.advance(WAIT_LINE_AFTER_MS);
    expect(events).toEqual(['shown']);
    end();
    expect(events).toEqual(['shown', 'hidden']);
  });

  test('a failure ends the line at once, and a second end changes nothing', () => {
    const clock = fakeClock();
    const { events, show } = recorder();
    const end = startWaitLine(show, clock.schedule);
    clock.advance(WAIT_LINE_AFTER_MS + 2000);
    end();
    end();
    expect(events).toEqual(['shown', 'hidden']);
  });

  test('the spinner stays transparent for its first second, also under reduced motion', () => {
    // The step is a delay, never a duration: the reduced-motion block in
    // app/globals.css shortens every duration but no delay.
    const stylesheet = readFileSync(resolve(import.meta.dir, '../../app/globals.css'), 'utf8');
    expect(stylesheet).toContain('--animate-spin: spin 1s linear infinite, wait 0s 1s backwards;');
    expect(stylesheet).toMatch(/@keyframes wait \{\s*0% \{\s*opacity: 0;\s*\}\s*\}/);
    const spinner = readFileSync(resolve(import.meta.dir, '../../components/ui/spinner.tsx'), 'utf8');
    expect(spinner).toContain("'size-4 animate-spin'");
  });
});
