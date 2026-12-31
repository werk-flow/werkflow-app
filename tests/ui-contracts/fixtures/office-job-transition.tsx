import { OfficeJobRefreshFixture } from '../route-refresh-boundaries';
import { LifecycleRouteFixture } from '../lifecycle-route-fixture';
import { mountFixture } from '../mount-fixture';

mountFixture(
  <OfficeJobRefreshFixture>
    <LifecycleRouteFixture />
  </OfficeJobRefreshFixture>,
);
