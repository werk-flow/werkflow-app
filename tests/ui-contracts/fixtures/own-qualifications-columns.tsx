import {
  OwnQualificationRows,
  OwnQualificationRowsSkeleton,
} from '@/components/mitarbeiter/own-qualification-rows';
import { longOwnQualifications } from '../qualification-fixture';
import { ContractPage } from '../contract-page';
import { mountFixture } from '../mount-fixture';

// The table while loading, with a valid entry and with one whose validity has not begun.
mountFixture(
  <ContractPage>
    <>
      <OwnQualificationRowsSkeleton />
      {['2026-06-01', '2025-12-31'].map((today) => (
        <OwnQualificationRows key={today} capabilities={longOwnQualifications().capabilities} today={today} />
      ))}
    </>
  </ContractPage>,
);
