import { useRef, useState } from 'react';
import { ConfirmActionDialog } from '@/components/shared/confirm-action-dialog';
import { usePageBodies } from '@/components/shared/page-body-keyboard-scroll';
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
import { BannerProvider, useBanner } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { TimeBlock } from '@/components/kalender/day-view/time-block';
import { calculateCalendarWorkBlocks } from '@/lib/time-tracking/calendar-blocks';
import type { TimeEntry } from '@/lib/time-tracking/types';
import { PageBody } from '@/components/shared/page-shell';

const shortEntries: TimeEntry[] = ['clock_in', 'clock_out'].map((kind, index) => {
  const timestamp = `2026-09-08T08:0${index * 2}:00.000Z`;
  return {
    id: `short-${index}`,
    userId: 'worker',
    organizationId: 'org',
    entryType: kind === 'clock_in' ? 'clock_in' : 'clock_out',
    timestamp,
    isManual: false,
    jobId: null,
    status: 'approved',
    reviewedBy: null,
    reviewedAt: null,
    createdAt: timestamp,
    updatedAt: timestamp,
    activityKind: 'travel',
  };
});
const shortBlock = calculateCalendarWorkBlocks(shortEntries)[0];

declare global {
  interface Window {
    /** Answers the running confirm of the shared action dialog: a failure sentence, null, or a throw. */
    uiContractConfirmAnswer?: (answer: string | null | Error) => void;
  }
}

/** The shared confirm-and-action dialog; the spec answers its request. */
function ConfirmActionProbe(): React.JSX.Element {
  return (
    <ConfirmActionDialog
      trigger={<Button>Team auflösen</Button>}
      title="Team „Probe“ auflösen?"
      description="Das Team bleibt mit seiner Historie erhalten."
      confirmLabel="Team auflösen"
      variant="destructive"
      onConfirm={() =>
        new Promise<string | null>((resolve, reject) => {
          window.uiContractConfirmAnswer = (answer) =>
            answer instanceof Error ? reject(answer) : resolve(answer);
        })
      }
    />
  );
}

/**
 * A confirmation longer than a phone screen, built without AlertDialogBody or an extra class. Its
 * action fails at once and keeps the dialog open, as a refused server answer does.
 */
function LongConfirmation(): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <AlertDialog open={open} onOpenChange={setOpen}>
      <Button onClick={() => setOpen(true)}>Lange Bestätigung öffnen</Button>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Organisation „Probe“ löschen?</AlertDialogTitle>
          {Array.from({ length: 20 }, (_, index) => (
            <AlertDialogDescription key={index}>
              Absatz {index + 1}: Aufträge, Projekte, Kunden, Dokumente und Einsätze dieser Organisation
              werden endgültig gelöscht. Erfasste Zeiten bleiben für die Lohnabrechnung erhalten.
            </AlertDialogDescription>
          ))}
        </AlertDialogHeader>
        <AlertDialogFooter error={error}>
          <AlertDialogCancel>Abbrechen</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            onClick={(event) => {
              event.preventDefault();
              setError('Die Organisation konnte nicht gelöscht werden.');
            }}
          >
            Endgültig löschen
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

function PresentationControls(): React.JSX.Element {
  const { showBanner, dismissBanner } = useBanner();
  const [openedBlock, setOpenedBlock] = useState(false);
  const [soleControlDisabled, setSoleControlDisabled] = useState(false);
  // The app shell owns the page-body keyboard scroll; the fixture mounts the same hook around its PageBody.
  const mainRef = useRef<HTMLDivElement>(null);
  usePageBodies(mainRef);
  return (
    <main className="space-y-4 p-6" style={{ paddingTop: 96 }}>
      <Button
        onClick={() => showBanner({ variant: 'success', message: 'Erster Hinweis', autoDismissMs: null })}
      >
        Erster Hinweis
      </Button>
      <Button
        onClick={() =>
          showBanner({
            variant: 'info',
            message: 'Zweiter Hinweis',
            autoDismissMs: null,
            actionLabel: 'Weiter',
            onAction: () =>
              showBanner({ variant: 'success', message: 'Aktion abgeschlossen', autoDismissMs: null }),
          })
        }
      >
        Zweiter Hinweis
      </Button>
      <Button onClick={dismissBanner}>Ausblenden</Button>
      <Button
        onClick={() =>
          showBanner({
            variant: 'success',
            message: 'Kunde „Sanitärgroßhandelsgesellschaftsniederlassungsverwaltung“ archiviert',
            autoDismissMs: null,
          })
        }
      >
        Langer Name
      </Button>
      <LongConfirmation />
      <ConfirmActionProbe />
      <section aria-label="Seitenkörper">
        <Button onClick={() => setSoleControlDisabled((current) => !current)}>Knopf umschalten</Button>
        <div ref={mainRef} style={{ height: 160, display: 'flex', flexDirection: 'column' }}>
          <PageBody>
            <div hidden>
              <Button>Versteckter Knopf</Button>
            </div>
            <Button disabled={soleControlDisabled}>Einziger Knopf</Button>
            <div style={{ height: 600 }} />
          </PageBody>
        </div>
      </section>
      <section aria-label="Kurze Fahrt" className="relative" style={{ height: 64 }}>
        {shortBlock && (
          <TimeBlock
            block={shortBlock}
            segments={[{ id: 'short', type: 'work', startMinutes: 0, endMinutes: 2, elapsedMs: 2 * 60_000 }]}
            startMinutes={0}
            endMinutes={2}
            hourWidth={60}
            laneTop="3px"
            laneHeight="50px"
            changeRequestMap={{}}
            showName={null}
            canManage
            onOpen={() => setOpenedBlock(true)}
            onPointerDownMove={() => {}}
            onPointerDownEdge={() => {}}
          />
        )}
      </section>
      <output aria-label="Zeitblock geöffnet">{openedBlock ? 'Ja' : 'Nein'}</output>
    </main>
  );
}

export function PresentationFixture(): React.JSX.Element {
  return (
    <BannerProvider>
      <PresentationControls />
    </BannerProvider>
  );
}
