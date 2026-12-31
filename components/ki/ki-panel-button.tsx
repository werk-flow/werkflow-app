'use client';

import { Sparkles } from 'lucide-react';
import { useState } from 'react';

import { lazyDialog } from '@/components/shared/lazy-dialog';
import { Button } from '@/components/ui/button';
import { useHydrated } from '@/hooks/use-hydrated';
import { AI_SUBJECT_TASKS, type AiSubject } from '@/lib/ai/subject';
import type { OrgRole } from '@/lib/roles';
import type { KiPanelKept } from './ki-panel';

// A page's „Mit KI …“ button (werk-flow/werkflow-planning#540). The panel and the whole chat
// download on its intent or first press, so the page's own bundle carries only this button.
const lazyKiPanel = lazyDialog(() => import('./ki-panel').then((mod) => mod.KiPanel));

type KiPanelSubject = { organizationId: string; userId: string; role: OrgRole; subject: AiSubject };

/** The panel beside its button, for a page whose button moves while the panel is open. */
export function useKiPanel({ organizationId, userId, role, subject }: KiPanelSubject): {
  button: (size?: 'form-submit') => React.JSX.Element;
  panel: React.JSX.Element;
} {
  const [open, setOpen] = useState(false);
  // The panel's thread outlives its closing while the page stays: reopened, it continues.
  const [kept, setKept] = useState<KiPanelKept | null>(null);
  const waiting = lazyKiPanel.useWaiting(open);
  // Server HTML has no handler yet: the button waits until React owns its events.
  const hydrated = useHydrated();
  return {
    button: (size) => (
      // An empty draft shows this among its form's first choices, where a plain button would submit.
      <Button
        type="button"
        variant="outline"
        size={size}
        data-focus-key="ki-panel"
        disabled={!hydrated}
        pending={waiting}
        onPointerEnter={lazyKiPanel.preload}
        onFocus={lazyKiPanel.preload}
        onClick={() => setOpen(true)}
      >
        <Sparkles />
        {AI_SUBJECT_TASKS[subject.kind].button}
      </Button>
    ),
    panel: (
      <lazyKiPanel.Dialog
        open={open}
        onOpenChange={setOpen}
        organizationId={organizationId}
        userId={userId}
        role={role}
        subject={subject}
        kept={kept}
        onKeep={setKept}
      />
    ),
  };
}

export function KiPanelButton(props: KiPanelSubject): React.JSX.Element {
  const { button, panel } = useKiPanel(props);
  return (
    <>
      {button()}
      {panel}
    </>
  );
}
