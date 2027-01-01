import { CircleCheck, Eye, Images, ScanSearch, Send, type LucideIcon } from 'lucide-react';

import { ListResultSkeleton } from '@/components/shared/list-result-frame';
import { StageChart } from '@/components/shared/stage-chart';
import { Section } from '@/components/shared/section';
import type { PhotoCasePage } from '@/lib/photo-cases/list-page';
import { PHOTO_CASE_STAGE_LABELS, PHOTO_CASE_STAGES, type PhotoCaseStage } from '@/lib/photo-cases/stages';

export const NEW_PHOTO_LINK = { label: 'Neuer Link', docked: true } as const;

const STAGE_ICONS: Record<PhotoCaseStage, LucideIcon> = {
  gesendet: Send,
  geoeffnet: Eye,
  fotos: Images,
  geprueft: ScanSearch,
  bereit: CircleCheck,
};

export function PhotoCaseFigures({
  counts,
  selected,
  onSelect,
}: {
  counts: PhotoCasePage['counts'] | null;
  selected: PhotoCaseStage;
  onSelect: (stage: PhotoCaseStage) => void;
}) {
  const steps = PHOTO_CASE_STAGES.map((id) => ({
    id,
    name: PHOTO_CASE_STAGE_LABELS[id],
    icon: STAGE_ICONS[id],
    count: counts?.[id] ?? null,
  }));
  return (
    <Section
      title="Fotos vor der Fahrt"
      note="Der Kunde schickt Fotos über einen Link, bevor jemand hinfährt. Wähle einen Schritt, um die Kunden darin zu sehen."
      state={{
        kind: 'ready',
        content: (
          <StageChart
            steps={steps}
            selected={selected}
            onSelect={onSelect}
            singular="Kunde"
            plural="Kunden"
          />
        ),
      }}
    />
  );
}

/** The customers of a step before they are read. */
export function PhotoCaseRowsSkeleton({ count }: { count: number }) {
  return (
    <div className="divide-y">
      {Array.from({ length: count }, (_, row) => (
        <ListResultSkeleton key={row} meta="Handynummer und Datum" />
      ))}
    </div>
  );
}
