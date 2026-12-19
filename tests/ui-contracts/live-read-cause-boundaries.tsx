import { AttentionCountProvider, useAttentionCounts } from '@/components/realtime/attention-count-provider';
import { RealtimeProvider } from '@/components/realtime/realtime-provider';
import { OpenDialogProvider } from '@/components/ui/open-dialog-context';

function Counts(): React.JSX.Element {
  const counts = useAttentionCounts();
  return <p aria-label="Offene Aufgaben">{counts.actionableCount}</p>;
}

/** The app shell's counts read over the real live view, realtime provider and fetch (live-read-cause.spec.ts). */
export function LiveReadCauseFixture(): React.JSX.Element {
  return (
    <OpenDialogProvider>
      <RealtimeProvider>
        <AttentionCountProvider>
          <Counts />
        </AttentionCountProvider>
      </RealtimeProvider>
    </OpenDialogProvider>
  );
}
