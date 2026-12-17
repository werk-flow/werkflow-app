import type { ReactNode } from 'react';
import { Archive } from 'lucide-react';

import { SettingsCardHeading } from '@/components/settings/settings-card-heading';
import { SETTINGS_CARDS } from '@/components/settings/settings-card-texts';
import { Card, CardContent } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';

// The layout of Einstellungen → Datenexport, shared by the page and its skeleton.

/** What an export holds and how it runs, around its start button. */
export function StartExportFrame({ children }: { children: ReactNode }) {
  return (
    <Card>
      <SettingsCardHeading {...SETTINGS_CARDS.organizationExport} />
      <CardContent className="space-y-4">
        <ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">
          <li>Große Organisationen erhalten den Export in mehreren Teilen. Lade jeden Teil herunter.</li>
          <li>
            Bleib auf dieser Seite, bis alle Teile fertig sind. Ein fehlender Teil lässt sich hier nachholen.
          </li>
          <li>Jeder Teil lässt sich 7 Tage lang herunterladen. Danach löscht WerkFlow ihn.</li>
        </ul>
        {children}
      </CardContent>
    </Card>
  );
}

export function NoExportsYet() {
  return (
    <EmptyState
      icon={Archive}
      title="Noch keine Exporte"
      reason="Du hast die Daten deiner Organisation noch nie exportiert."
      nextStep="Starte oben einen Export, um alles herunterzuladen."
    />
  );
}
