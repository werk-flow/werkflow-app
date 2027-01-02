'use client';
import { useEffect, useRef, type ReactNode } from 'react';
import { Copy } from 'lucide-react';
import { useRealtimeRouterRefresh } from '@/hooks/use-realtime-router-refresh';
import { useBanner } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';

export function FieldLiveOverview({ children }: { children: ReactNode }) {
  const overviewRef = useRef<HTMLDivElement>(null);

  useRealtimeRouterRefresh({
    tables: [
      'work_artifacts',
      'jobs',
      // An employee cannot select the equipment, contact or inventory rows behind this page.
      'job_equipment_signals',
      'projects',
      'job_assignments',
      'planning_dispatches',
      'planning_dispatch_recipients',
      // An office decision on the job's access proposal shows on the Einsatzort.
      'site_access_proposals',
      'job_instruction_items',
      // Step history names the author and the last person to change the step.
      'profile_signals',
      // A photo filed for a step moves the count of the photos the office asked for.
      'job_instruction_item_evidence_fulfillments',
      'work_handover_packages',
      'job_material_lines',
      'inventory_stock_levels',
      'inventory_movements',
      'documents',
      'document_links',
    ],
  });

  useEffect(() => {
    overviewRef.current?.setAttribute('data-realtime-ready', 'true');
  }, []);

  return (
    <div ref={overviewRef} data-testid="field-work-pack-overview">
      {children}
    </div>
  );
}

export function CopyFieldAddress({ address, compact = false }: { address: string; compact?: boolean }) {
  const { showBanner } = useBanner();
  async function copyAddress(): Promise<void> {
    try {
      await navigator.clipboard.writeText(address);
      showBanner({ variant: 'success', message: 'Die Adresse wurde kopiert.' });
    } catch {
      showBanner({ variant: 'error', message: 'Die Adresse konnte nicht kopiert werden.' });
    }
  }

  const icon = <Copy className="size-4" />;
  const props = { variant: 'ghost', type: 'button', onClick: () => void copyAddress() } as const;
  return compact ? (
    <Button {...props} size="icon" className="min-w-11 shrink-0" label="Adresse kopieren">
      {icon}
    </Button>
  ) : (
    <Button {...props} className="min-w-0 flex-1 px-2 sm:flex-none sm:px-4" aria-label="Adresse kopieren">
      {icon}Adresse
    </Button>
  );
}
