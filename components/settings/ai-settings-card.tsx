'use client';

import { useEffect, useRef, useState } from 'react';

import { RegionLoadError } from '@/components/shared/region-load-error';
import { AI_SWITCH_NOTE_ID, AiSwitchFrame } from '@/components/settings/ai-switch-frame';
import { AiNotReleased } from '@/components/settings/organization-parts';
import { AI_NOT_RELEASED } from '@/components/settings/settings-card-texts';
import { ListCheckbox } from '@/components/ui/list-checkbox';
import { useRealtimeRouterRefresh } from '@/hooks/use-realtime-router-refresh';
import { useServerAction } from '@/hooks/use-server-action';
import { useSettleOnChange } from '@/hooks/use-settle-on-change';
import { describeFailure } from '@werkflow/copy/action-messages';
import { AI_PRODUCT_NAME } from '@/lib/ai/name';
import type { AiOrganizationSwitch } from '@/lib/ai/settings';
import { setAiEnabled } from '@/lib/ai/settings-actions';

const ERROR_MESSAGES = {
  not_authorized: `Nur Admins können ${AI_PRODUCT_NAME} ein- oder ausschalten.`,
  not_a_member: 'Du bist kein Mitglied dieser Organisation mehr. Lade die Seite neu.',
  not_released: AI_NOT_RELEASED,
  update_failed: `${AI_PRODUCT_NAME} konnte nicht umgeschaltet werden. Versuche es erneut.`,
} satisfies Record<string, string>;

/** The admin's switch for WerkFlow KI in the organization settings. */
export function AiSettings({
  organizationId,
  state,
}: {
  organizationId: string;
  state: AiOrganizationSwitch | 'load_failed';
}) {
  // Another admin's change reaches this switch as a route refresh.
  useRealtimeRouterRefresh({ tables: ['ai_organization_settings'] });
  if (state === 'load_failed')
    return <RegionLoadError title={`${AI_PRODUCT_NAME} konnte nicht geladen werden`} />;
  if (!state.released) return <AiNotReleased />;
  return (
    <AiSwitch organizationId={organizationId} serverEnabled={state.enabled} serverRevision={state.revision} />
  );
}

function AiSwitch({
  organizationId,
  serverEnabled,
  serverRevision,
}: {
  organizationId: string;
  serverEnabled: boolean;
  serverRevision: number;
}) {
  // The rendered revision, current before useSettleOnChange's effect reports
  // the render: this effect is declared first, so it runs first.
  const renderedRevision = useRef(serverRevision);
  useEffect(() => {
    renderedRevision.current = serverRevision;
  }, [serverRevision]);
  const settleOnChange = useSettleOnChange(serverRevision);
  const sinceRef = useRef<number | undefined>(undefined);
  // The value the admin asked for, shown until the refreshed props carry it.
  const [requested, setRequested] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { run, isPending, isSettling } = useServerAction(setAiEnabled, {
    // The action revalidates, so its response renders the new props. A save
    // settles once the props carry its own revision or a later one, so the
    // render of another admin's earlier save does not settle it; the mark
    // taken before the call catches a render that lands first.
    settle: async (result) => {
      if (!result.success) return;
      let since = sinceRef.current;
      while (renderedRevision.current < result.revision) {
        const seen = settleOnChange.markChange();
        if (!(await settleOnChange.confirmChange(since))) break;
        since = seen;
      }
      setRequested(null);
    },
  });
  const busy = isPending || isSettling;
  const enabled = requested ?? serverEnabled;

  // A micro-toggle: it flips at once, stays quiet on success and turns back with the error.
  async function toggle(next: boolean) {
    setRequested(next);
    setError(null);
    sinceRef.current = settleOnChange.markChange();
    try {
      const result = await run({ organizationId, enabled: next });
      if (!result.success) {
        setRequested(null);
        setError(describeFailure(result.error, ERROR_MESSAGES, ERROR_MESSAGES.update_failed));
      }
    } catch {
      setRequested(null);
      setError(ERROR_MESSAGES.update_failed);
    }
  }

  // The checkbox and its sentence show the asked-for value until the refreshed props confirm it.
  return (
    <AiSwitchFrame
      enabled={enabled}
      busy={busy}
      error={error}
      checkbox={
        <ListCheckbox
          checked={enabled}
          disabled={busy}
          aria-describedby={AI_SWITCH_NOTE_ID}
          onCheckedChange={(checked) => void toggle(checked === true)}
        />
      }
    />
  );
}
