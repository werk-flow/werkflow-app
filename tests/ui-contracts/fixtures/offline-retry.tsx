import { ReturnOnSignal } from '@/app/offline/return-on-signal';
import { RetryButton } from '@/app/offline/retry-button';
import { mountFixture } from '../mount-fixture';

mountFixture(
  <main>
    <ReturnOnSignal />
    <RetryButton />
  </main>,
);
