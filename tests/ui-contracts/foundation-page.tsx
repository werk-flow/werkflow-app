import { StageChart } from '@/components/shared/stage-chart';
import { CircleCheck, Eye, Images, ScanSearch, Send } from 'lucide-react';
import { Block, Group, ignore } from './foundation-parts';
import { useState, useSyncExternalStore } from 'react';
import { PageBody } from '@/components/shared/page-shell';
import { BannerProvider } from '@/components/ui/banner';
import { ListBlock, MessageBlock, PageBlock, PageTitle, RegionBlock } from './foundation-content';
import { ButtonBlock, ControlBlock, FieldBlock } from './foundation-controls';
import { LayerBlock } from './foundation-layers';
import { exposeInteractionStates } from './foundation-stylesheet';
import { LinkSignBlock, MarkerBlock, TaskSignBlock, TimeSignBlock } from './foundation-markers';
import { StatusBlock } from './foundation-status';
import { ColorBlock, SpaceBlock, TypeBlock } from './foundation-tokens';

/**
 * The living Grundlagen page: the app's real components and tokens on one page, for the owner and
 * for reviewers. It lives in the contract bundle, so no route and no byte of it ships.
 * `foundation.spec.ts` renders it; `lib/ui/foundation-page.test.ts` fails when a registry component
 * is missing here.
 */
const darkScheme = window.matchMedia('(prefers-color-scheme: dark)');

function subscribeToScheme(onChange: () => void): () => void {
  darkScheme.addEventListener('change', onChange);
  return () => darkScheme.removeEventListener('change', onChange);
}

function initializeFoundationPage(): void {
  if (window.uiContractFixture === 'foundation') exposeInteractionStates();
}

export function FoundationPage(): React.JSX.Element {
  // The colour block reads its values from the stylesheet, so a theme change reads them again.
  const dark = useSyncExternalStore(subscribeToScheme, () => darkScheme.matches);
  return (
    <BannerProvider>
      {/* An alert dialog is always modal and hides the page from assistive technology, except live regions. */}
      <main aria-live="off">
        <PageTitle />
        <PageBody maxWidth="wide">
          <ColorBlock key={dark ? 'dark' : 'light'} />
          <StatusBlock />
          <MarkerBlock />
          <TaskSignBlock />
          <LinkSignBlock />
          <TimeSignBlock />
          <TypeBlock />
          <SpaceBlock />
          <ButtonBlock />
          <ControlBlock />
          <FieldBlock />
          <ListBlock />
          <StageBlock />
          <RegionBlock />
          <MessageBlock />
          <PageBlock />
          <LayerBlock />
        </PageBody>
      </main>
    </BannerProvider>
  );
}

const steps = [
  { id: 'sent', name: 'Link gesendet', icon: Send, count: 4 },
  { id: 'opened', name: 'Geöffnet', icon: Eye, count: 1 },
  { id: 'photos', name: 'Fotos da', icon: Images, count: 2 },
  { id: 'checked', name: 'KI hat geprüft', icon: ScanSearch, count: 0 },
  { id: 'ready', name: 'Bereit', icon: CircleCheck, count: 7 },
];

function StageBlock() {
  const [selected, select] = useState('ready');
  return (
    <Block title="Ablauf" purpose="Wähle einen Schritt, um die Kunden darin zu sehen.">
      <StageChart steps={steps} selected={selected} onSelect={select} singular="Kunde" plural="Kunden" />
      <Group title="Wird geladen">
        <StageChart
          steps={steps.map((step) => ({ ...step, count: null }))}
          selected={selected}
          onSelect={ignore}
          singular="Kunde"
          plural="Kunden"
        />
      </Group>
    </Block>
  );
}

initializeFoundationPage();
