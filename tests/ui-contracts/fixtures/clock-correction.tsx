import { ManualEntryDialog } from '@/components/manual-entry-dialog';
import { ClockContractFixture } from '../clock-boundaries';
import { mountFixture } from '../mount-fixture';

// The clock whose „Korrektur beantragen“ opens the app's own form instead of the stand-in.
window.contractCorrectionForm = ManualEntryDialog;
mountFixture(<ClockContractFixture />);
