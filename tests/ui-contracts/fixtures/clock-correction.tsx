import { ManualEntryDialog } from '@/components/manual-entry-dialog';
import { answerReads } from '../background-read-boundaries';
import { ClockContractFixture } from '../clock-boundaries';
import { CLOCK_USER_ID } from '../clock-state-fixture';
import { mountFixture } from '../mount-fixture';

// The clock whose „Korrektur beantragen“ opens the app's own form instead of the stand-in. An Admin's
// plain form offers the company's people.
window.contractCorrectionForm = ManualEntryDialog;
answerReads({
  'organization-member-options': () => ({
    success: true,
    members: [
      {
        user_id: CLOCK_USER_ID,
        first_name: 'Erika',
        last_name: 'Muster',
        email: 'erika@example.com',
        role: 'admin',
      },
    ],
  }),
});
mountFixture(<ClockContractFixture />);
