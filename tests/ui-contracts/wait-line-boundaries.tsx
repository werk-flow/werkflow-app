// The wait ladder's five-second step (lib/ui/wait-ladder.ts) through the real
// BannerProvider and useServerAction: each button runs an action that answers
// only when the spec calls its resolver.
import { BannerProvider } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { useServerAction } from '@/hooks/use-server-action';

declare global {
  interface Window {
    uiContractWaitLine: { answers: Record<string, () => void> };
  }
}

window.uiContractWaitLine = { answers: {} };

function SlowAction({ name }: { name: string }) {
  const action = useServerAction(
    () =>
      new Promise<void>((resolve) => {
        window.uiContractWaitLine.answers[name] = resolve;
      }),
    { waitLine: `Vorgang ${name} läuft …` },
  );
  return (
    <Button pending={action.isPending} onClick={() => void action.run()}>
      Vorgang {name} starten
    </Button>
  );
}

export function WaitLineContractFixture() {
  return (
    <BannerProvider>
      <main>
        <h1>Komponentenverträge</h1>
        <SlowAction name="A" />
        <SlowAction name="B" />
      </main>
    </BannerProvider>
  );
}
