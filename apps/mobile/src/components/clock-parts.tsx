import type { ClockActionIcon } from '@werkflow/copy/clock-actions';
import { useState, type ReactNode } from 'react';
import {
  CLOCK_FAILED,
  NEEDS_REVIEW,
  OPEN_ON_WEB,
  STORAGE_FAILED,
  TAP_NOT_SAVED,
  WRONG_CLOCK,
} from '@/clock-messages';
import { RetryBanner } from '@/components/retry-banner';
import { Banner } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import type { SymbolName } from '@/components/ui/icon';
import { openTimeOnWeb } from '@/components/web-pages';
import { retryClock, saveTapAgain, useClock, useUnsentTime } from '@/session/phone-session';

// What the clock's sheet and the time card on „Heute“ both show, so that they never disagree.

export const CLOCK_SYMBOLS: Record<ClockActionIcon, SymbolName> = {
  work: 'briefcase-business',
  travel: 'route',
  break: 'coffee',
  resume: 'play',
  job: 'arrow-left-right',
  end: 'square',
  more: 'menu',
};

/**
 * Why the clock takes no tap or could not be read, each with its step. `settle` follows a tap that is
 * saved again. `children` is what stands between them about the unsent time.
 */
export function ClockNotices({
  settle,
  children,
}: {
  settle: (saved: Promise<boolean>) => Promise<unknown>;
  children?: ReactNode;
}) {
  const { failed, unsaved, wrongClock } = useClock();
  const { failed: storeFailed } = useUnsentTime();
  return (
    <>
      {wrongClock && <Banner tone="error" message={WRONG_CLOCK[wrongClock]} />}
      {unsaved && (
        <RetryBanner
          tone="error"
          message={TAP_NOT_SAVED}
          waits={wrongClock === 'refused'}
          retry={async () => void (await settle(saveTapAgain()))}
        />
      )}
      {children}
      {failed && (
        <RetryBanner tone="error" message={storeFailed ? STORAGE_FAILED : CLOCK_FAILED} retry={retryClock} />
      )}
    </>
  );
}

/** A session the phone can only show: its steps are on the web. */
export function ClockReview() {
  const [webError, setWebError] = useState<string | null>(null);
  return (
    <>
      <Banner tone="info" message={NEEDS_REVIEW} />
      {webError && <Banner tone="error" message={webError} />}
      <Button variant="outline" label={OPEN_ON_WEB} onPress={() => void openTimeOnWeb().then(setWebError)} />
    </>
  );
}
