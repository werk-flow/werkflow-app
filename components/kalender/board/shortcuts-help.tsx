'use client';

import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

type Shortcut = [keys: string, description: string];

const NAVIGATION: Shortcut[] = [
  ['t', 'Heute'],
  ['j / k', 'Nächster / vorheriger Zeitraum'],
];

const OPEN_CARD: Shortcut = ['Tab, Enter', 'Zur nächsten Karte, Terminübersicht öffnen'];
const HELP_AND_ZOOM: Shortcut[] = [
  ['?', 'Diese Übersicht'],
  ['+ / -', 'Nur Tag: vergrößern / verkleinern'],
];

// The container owns the command keys, the week and month grids their own navigation.
const PLANNING_SHORTCUTS: Shortcut[] = [
  ...NAVIGATION,
  ['d / w / m', 'Tag / Plantafel / Monat'],
  ['c', 'Neuen Kalendereintrag anlegen'],
  ['z', 'Letzte Ablage rückgängig machen, solange der Hinweis sichtbar ist'],
  OPEN_CARD,
  ['Esc', 'Ziehen abbrechen; Übersicht, Dialog oder Parkplatz schließen'],
  ...HELP_AND_ZOOM,
  ['Pfeiltasten, Enter', 'Plantafel und Monat: zwischen Zellen bewegen; im Monat öffnet Enter den Tag'],
  ['Alt + Ziehen', 'Nur Plantafel: Termin kopieren statt verschieben'],
  ['Shift + Ziehen', 'Ablage trotz Hinweis; im Tag feines 5-Minuten-Raster'],
];

const PERSONAL_SHORTCUTS: Shortcut[] = [
  ...NAVIGATION,
  ['d / w / m', 'Tag / Woche / Monat'],
  OPEN_CARD,
  ['Esc', 'Übersicht oder Dialog schließen'],
  ...HELP_AND_ZOOM,
  ['Pfeiltasten, Enter', 'Im Wochen- und Monatsraster navigieren. Im Monat öffnet Enter den Tag.'],
];

/** The `?` overlay (P1-24a, criterion 18). */
export function ShortcutsHelp({
  canEditPlanning,
  open,
  onOpenChange,
}: {
  canEditPlanning: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}): React.JSX.Element {
  const shortcuts = canEditPlanning ? PLANNING_SHORTCUTS : PERSONAL_SHORTCUTS;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="md">
        <DialogHeader>
          <DialogTitle>Tastenkürzel</DialogTitle>
          <DialogDescription>
            Die Kürzel gelten im Kalender außerhalb von Eingabefeldern und Dialogen.
          </DialogDescription>
        </DialogHeader>
        <DialogBody>
          <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 text-sm">
            {shortcuts.map(([keys, description]) => (
              <div key={keys} className="contents">
                <dt>
                  <kbd className="rounded-xs border bg-muted px-1.5 py-0.5 text-2xs font-medium">{keys}</kbd>
                </dt>
                <dd className="text-muted-foreground">{description}</dd>
              </div>
            ))}
          </dl>
        </DialogBody>
      </DialogContent>
    </Dialog>
  );
}
