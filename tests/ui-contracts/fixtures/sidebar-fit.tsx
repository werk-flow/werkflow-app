import { PressFeedback } from '@/components/ui/banner';
import { SidebarFitContractFixture } from '../sidebar-fit-boundaries';
import { mountFixture } from '../mount-fixture';

mountFixture(
  <>
    <PressFeedback />
    <SidebarFitContractFixture />
  </>,
);
