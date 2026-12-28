import type { ComponentProps, ReactElement, ReactNode } from 'react';

import { SETTINGS_CARDS } from '@/components/settings/settings-card-texts';
import { SettingsNote } from '@/components/settings/settings-note';
import { Unseen } from '@/components/settings/settings-unseen';
import { Button, BUTTON_WIDTH } from '@/components/ui/button';
import { ErrorText } from '@/components/ui/error-text';
import { ListRow } from '@/components/ui/list-row';
import { cn } from '@/lib/utils';

// Einstellungen → Datenexport: what the page and its loading screen share.

export const START_GROUP = { id: 'export-starten', ...SETTINGS_CARDS.organizationExport } as const;
export const START_SUBMIT = { label: 'Export starten' } as const;
/** Heads the place of the exports while there is none to name. */
export const HISTORY_GROUP = { id: 'exporte', title: 'Exporte' } as const;
export const NO_EXPORTS = {
  size: 'compact',
  title: 'Noch keine Exporte',
  reason: 'Du hast die Daten deiner Organisation noch nie exportiert.',
  nextStep: 'Starte oben einen Export, um alles herunterzuladen.',
} as const;

/** How an export runs, above its start button. */
export function ExportInstructions() {
  return (
    <ul className="list-disc space-y-1 pl-5 text-action text-muted-foreground">
      <li>Große Organisationen erhalten den Export in mehreren Teilen. Lade jeden Teil herunter.</li>
      <li>
        Bleib auf dieser Seite, bis alle Teile fertig sind. Ein fehlender Teil lässt sich hier nachholen.
      </li>
      <li>Jeder Teil lässt sich 7 Tage lang herunterladen. Danach löscht WerkFlow ihn.</li>
    </ul>
  );
}

/** One export: its parts as divided rows, then what is missing with its step, and what is gone. */
export function ExportFrame({
  rows,
  stale,
  missing,
  note,
}: {
  rows: ReactNode;
  stale?: boolean;
  missing?: ComponentProps<typeof MissingParts> | null;
  note?: string | null;
}) {
  return (
    <div
      data-testid="organization-export"
      inert={stale || undefined}
      className={cn('grid min-w-0 gap-3.5 wrap-anywhere', stale && 'opacity-60')}
    >
      <ul className="divide-y">{rows}</ul>
      {missing && <MissingParts {...missing} />}
      {note && <SettingsNote text={note} />}
    </div>
  );
}

function MissingParts({ count, onBuild }: { count: number; onBuild: () => void }) {
  return (
    <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
      <SettingsNote text={count === 1 ? 'Ein Teil fehlt noch.' : `${count} Teile fehlen noch.`} />
      <Button type="button" variant="outline" className={BUTTON_WIDTH['form-submit']} onClick={onBuild}>
        Fehlende Teile erstellen
      </Button>
    </div>
  );
}

/** A part with its state below and its step beside it, on a phone under it. */
export function ExportPartRow({
  title,
  status,
  error,
  action,
  loading = false,
}: {
  title: string;
  status: ReactElement;
  error?: string | null | undefined;
  action?: ReactElement | null | undefined;
  loading?: boolean;
}) {
  return (
    <li>
      <ListRow
        variant="result"
        skeleton={loading}
        className="flex flex-col gap-2.5 md:flex-row md:items-center md:justify-between gap-x-4"
      >
        <div className="grid min-w-0 gap-1">
          <p className="flex text-sm font-semibold">
            <Unseen loading={loading}>{title}</Unseen>
          </p>
          <div className="flex items-center gap-2">
            <Unseen loading={loading}>{status}</Unseen>
          </div>
          <ErrorText>{error}</ErrorText>
        </div>
        {action && <div className="shrink-0">{action}</div>}
      </ListRow>
    </li>
  );
}

/** The count line of an export while it loads, where the heading's description will be. */
export function ExportSummaryPlaceholder() {
  return (
    <p className="flex text-action" style={{ marginTop: 'calc(var(--spacing) * -2.5)' }}>
      <Unseen>14 Dateien, 44,1 MB · 1 von 2 Teilen fertig</Unseen>
    </p>
  );
}
