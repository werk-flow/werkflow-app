'use client';

import { memo } from 'react';
import { MessageSquareWarning } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { useHydrated } from '@/hooks/use-hydrated';
import { PROBLEM_REPORT_SHORTCUT, useProblemReportLauncher } from './problem-report-launcher';

/**
 * „Problem melden“ on every page: an icon in the phone header and beside the
 * logo in the desktop sidebar, a row at the foot of the phone menu. It renders
 * once React owns its events, so the server HTML of every page stays as it was
 * (lab.field.cold-start); an icon keeps its box until then. A navigation
 * re-renders the sidebar, never this button. The phone menu passes `onPress`,
 * which closes the menu before the report starts.
 */
export const ProblemReportButton = memo(function ProblemReportButton({
  placement,
  onPress,
}: {
  placement: 'header' | 'sidebar' | 'menu';
  onPress?: (() => void) | undefined;
}) {
  const { start, preparing } = useProblemReportLauncher();
  const hydrated = useHydrated();
  if (placement === 'menu') {
    if (!hydrated) return null;
    return (
      <Button
        variant="ghost"
        className="w-full justify-start gap-2.5 px-2 font-medium has-[>svg]:px-2"
        pending={preparing}
        onClick={onPress ?? start}
      >
        <MessageSquareWarning className="size-4.5 text-muted-foreground" />
        Problem melden
      </Button>
    );
  }
  const inHeader = placement === 'header';
  if (!hydrated) return <div className={inHeader ? 'size-11' : 'size-8'} />;
  return (
    <Button
      variant="ghost"
      size={inHeader ? 'icon' : 'icon-sm'}
      label="Problem melden"
      title={inHeader ? undefined : `Problem melden (${PROBLEM_REPORT_SHORTCUT})`}
      aria-keyshortcuts={inHeader ? undefined : PROBLEM_REPORT_SHORTCUT}
      className={inHeader ? 'size-11' : 'text-muted-foreground'}
      pending={preparing}
      onClick={start}
    >
      <MessageSquareWarning className={inHeader ? 'size-5' : 'size-4.5'} />
    </Button>
  );
});
