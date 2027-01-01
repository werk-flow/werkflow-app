import { ListExample } from '../foundation-list';
import { mountFixture } from '../mount-fixture';

mountFixture(
  <main style={{ height: '100dvh', marginLeft: innerWidth >= 1024 ? 248 : 0 }}>
    <ListExample />
  </main>,
);
