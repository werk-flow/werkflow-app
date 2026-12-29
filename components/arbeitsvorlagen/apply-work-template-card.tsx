'use client';

import { useState, type ReactElement } from 'react';

import { lazyDialog } from '@/components/shared/lazy-dialog';
import { SectionTitle } from '@/components/shared/section-title';
import { Button } from '@/components/ui/button';
import type { WorkTemplateTargetType } from '@/lib/work-templates/types';

// Only Admin and Büro apply a template (`lab.field.cold-start`).
const lazyApplyWorkTemplateDialog = lazyDialog(() =>
  import('./apply-work-template-dialog').then((mod) => mod.ApplyWorkTemplateDialog),
);

type ApplyWorkTemplateCardProps = {
  targetType: WorkTemplateTargetType;
  targetId: string;
  onApplied?: () => void;
};

export function ApplyWorkTemplateCard(props: ApplyWorkTemplateCardProps): ReactElement {
  const [open, setOpen] = useState(false);
  // Each opening starts without the previous choice.
  const [opening, setOpening] = useState(0);
  return (
    <>
      <ApplyWorkTemplateIntro
        onOpen={() => {
          setOpening((current) => current + 1);
          setOpen(true);
        }}
      />
      {opening > 0 && (
        <lazyApplyWorkTemplateDialog.Dialog key={opening} {...props} open={open} onOpenChange={setOpen} />
      )}
    </>
  );
}

function ApplyWorkTemplateIntro({ onOpen }: { onOpen: () => void }) {
  return (
    <section className="flex flex-wrap items-center justify-between gap-3">
      <div className="min-w-0 flex-1 basis-64">
        <SectionTitle as="h2" className="text-foreground">
          Arbeitsvorlage
        </SectionTitle>
        <p className="mt-1 text-sm text-muted-foreground">
          Die Vorlage ergänzt Arbeitsschritte, geplantes Material und Anforderungen an Nachweise und
          Qualifikationen, ohne den Bestand oder Kalender zu verändern.
        </p>
      </div>
      <Button
        type="button"
        variant="outline"
        onClick={onOpen}
        onPointerEnter={lazyApplyWorkTemplateDialog.preload}
        onFocus={lazyApplyWorkTemplateDialog.preload}
      >
        Vorlage anwenden
      </Button>
    </section>
  );
}
