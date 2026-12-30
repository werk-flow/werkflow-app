import { Pencil, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { DialogTabs, DialogTabPanel } from '@/components/ui/dialog-tabs';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Block, Columns, Group, Stage } from './foundation-parts';

/**
 * An open layer inside a stage. Radix mounts every layer on the body, over the whole page; the
 * stage takes the mounted element in, so the page can show several at once.
 */
function StagedLayer({ name, height, children }: { name: string; height: number; children: ReactNode }) {
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const observer = new MutationObserver(() => {
      const layer = document.querySelector(`body > [data-staged-layer="${name}"]`);
      if (!layer) return;
      const overlay = layer.previousElementSibling;
      if (overlay?.matches('[data-slot$="-overlay"]')) host.current?.append(overlay);
      host.current?.append(layer);
    });
    observer.observe(document.body, { childList: true });
    return () => observer.disconnect();
  }, [name]);
  return (
    <Stage height={height}>
      <div ref={host} />
      {children}
    </Stage>
  );
}

export function LayerBlock() {
  const [tab, setTab] = useState<'contact' | 'place'>('contact');
  return (
    <Block
      title="Fenster und Menüs"
      purpose="Was sich über die Seite legt. Auf dem Handy kommen Dialoge von unten, am Schreibtisch stehen sie in der Mitte."
    >
      <Columns width={480}>
        <Group title="Dialog" note="Ein Formular oder eine Auswahl, ohne die Seite zu verlassen.">
          <StagedLayer name="dialog" height={360}>
            <Dialog open modal={false}>
              <DialogContent data-staged-layer="dialog" size="sm">
                <DialogHeader>
                  <DialogTitle>Kontaktperson anlegen</DialogTitle>
                  <DialogDescription>Sie erscheint danach beim Kunden.</DialogDescription>
                </DialogHeader>
                <Field label="Name">
                  <Input defaultValue="Mara Beispiel" />
                </Field>
                <DialogFooter>
                  <Button variant="outline">Abbrechen</Button>
                  <Button>Kontaktperson anlegen</Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>
          </StagedLayer>
        </Group>
        <Group title="DialogTabs" note="Während du speicherst, bleibt der aktuelle Reiter geöffnet.">
          <DialogTabs
            items={[
              { value: 'contact', label: 'Kontakt' },
              { value: 'place', label: 'Adresse' },
            ]}
            value={tab}
            onChange={setTab}
            pending={false}
          >
            <DialogTabPanel value="contact">Mara Beispiel</DialogTabPanel>
            <DialogTabPanel value="place">Musterstraße 7</DialogTabPanel>
          </DialogTabs>
        </Group>
        <Group title="AlertDialog" note="Fragt nach, bevor etwas endgültig ist.">
          <StagedLayer name="alert-dialog" height={360}>
            <AlertDialog open>
              <AlertDialogContent data-staged-layer="alert-dialog">
                <AlertDialogHeader>
                  <AlertDialogTitle>Auftrag „Heizung warten“ löschen?</AlertDialogTitle>
                  <AlertDialogDescription>
                    Der Auftrag und seine Notizen sind danach weg.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>Abbrechen</AlertDialogCancel>
                  <AlertDialogAction variant="destructive">Endgültig löschen</AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          </StagedLayer>
        </Group>
        <Group title="Sheet" note="Eine Seite am Rand, etwa für Einzelheiten.">
          <StagedLayer name="sheet" height={260}>
            <Sheet open modal={false}>
              <SheetContent data-staged-layer="sheet">
                <SheetHeader>
                  <SheetTitle>Einsatz am Montag</SheetTitle>
                  <SheetDescription>07:30 bis 09:00 Uhr, Musterweg 4</SheetDescription>
                </SheetHeader>
              </SheetContent>
            </Sheet>
          </StagedLayer>
        </Group>
        <Group title="DropdownMenu und Popover" note="Klappen an ihrem Button auf.">
          <div style={{ display: 'grid', gap: 144, justifyItems: 'start', paddingBottom: 96 }}>
            <DropdownMenu open modal={false}>
              <DropdownMenuTrigger asChild>
                <Button variant="outline">Weitere Aktionen</Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" side="bottom">
                <DropdownMenuItem>
                  <Pencil />
                  Bearbeiten
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem variant="destructive">
                  <Trash2 />
                  Löschen
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <Popover open>
              <PopoverTrigger asChild>
                <Button variant="outline">Hinweis</Button>
              </PopoverTrigger>
              <PopoverContent align="start" side="bottom">
                <p className="text-sm">Für diesen Tag gibt es schon einen Einsatz.</p>
              </PopoverContent>
            </Popover>
          </div>
        </Group>
      </Columns>
    </Block>
  );
}
