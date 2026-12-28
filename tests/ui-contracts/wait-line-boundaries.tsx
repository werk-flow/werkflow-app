// The wait ladder's five-second step (lib/ui/wait-ladder.ts) through the real
// BannerProvider and useServerAction: each button runs an action that answers
// only when the spec calls its resolver. Below them a page that Next keeps
// mounted but hidden after a navigation (cacheComponents), as an <Activity>.
import { Activity, useState } from 'react';
import { BannerProvider, useBanner } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { untilPageLeaves, usePendingTask, useServerAction } from '@/hooks/use-server-action';
import { ContractPathname } from './service-boundaries';

declare global {
  interface Window {
    uiContractWaitLine: { answers: Record<string, () => void> };
  }
}

window.uiContractWaitLine = { answers: {} };

const answered = (name: string) =>
  new Promise<void>((resolve) => {
    window.uiContractWaitLine.answers[name] = resolve;
  });

function SlowAction({ name }: { name: string }) {
  const action = useServerAction(() => answered(name), { waitLine: `Vorgang ${name} läuft …` });
  return (
    <Button pending={action.isPending} onClick={() => void action.run()}>
      Vorgang {name} starten
    </Button>
  );
}

/** A press that leaves the page after its answer, alone or beside a second run of the same hook. */
function LeavingAction() {
  const { run, isPending } = usePendingTask();
  const [failed, setFailed] = useState(false);
  // A caller reads what its press answered; a press that left the page answers nothing.
  const leave = () =>
    void run(async () => {
      await answered('Öffnen');
      return untilPageLeaves();
    }).then(() => setFailed(true));
  return (
    <>
      <Button pending={isPending} onClick={leave}>
        Öffnen
      </Button>
      <Button
        disabled={isPending}
        onClick={() => {
          leave();
          void run(() => answered('Nebenbei'));
        }}
      >
        Öffnen und nebenbei speichern
      </Button>
      {failed && <p>Der Aufrufer bekam eine Antwort.</p>}
    </>
  );
}

function SettlingAction() {
  const action = useServerAction(() => answered('Speichern'), { settle: () => answered('Nachlesen') });
  return (
    <Button pending={action.isPending || action.isSettling} onClick={() => void action.run()}>
      Speichern
    </Button>
  );
}

function KeptPage({ shown, toggle }: { shown: boolean; toggle: () => void }) {
  const { showBanner } = useBanner();
  return (
    <>
      <Button onClick={toggle}>{shown ? 'Seite verlassen' : 'Zurück zur Seite'}</Button>
      <Button
        onClick={() =>
          showBanner({ variant: 'info', page: '/auftrag', message: 'Erster Hinweis', autoDismissMs: null })
        }
      >
        Hinweis anzeigen
      </Button>
      <Activity mode={shown ? 'visible' : 'hidden'}>
        <LeavingAction />
        <SlowAction name="C" />
        <SettlingAction />
      </Activity>
    </>
  );
}

export function WaitLineContractFixture() {
  const [shown, setShown] = useState(true);
  return (
    <ContractPathname value={shown ? '/auftrag' : '/projekt'}>
      <BannerProvider>
        <main>
          <h1>Komponentenverträge</h1>
          <SlowAction name="A" />
          <SlowAction name="B" />
          <KeptPage shown={shown} toggle={() => setShown(!shown)} />
        </main>
      </BannerProvider>
    </ContractPathname>
  );
}
