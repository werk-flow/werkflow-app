import { FoundationSelection } from '../foundation-selection';
import { mountFixture } from '../mount-fixture';

mountFixture(
  <main style={{ height: '100dvh', position: 'relative' }}>
    <FoundationSelection atLimit={false} />
  </main>,
);
