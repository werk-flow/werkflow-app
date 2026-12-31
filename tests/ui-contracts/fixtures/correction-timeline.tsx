import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { CorrectionTimelineFields } from '@/components/zeiterfassung/time-correction-dialog-timeline';
import { useCorrectionTimeline } from '@/components/zeiterfassung/time-correction-dialog-timeline-state';
import { ContractPage } from '../contract-page';
import { mountFixture } from '../mount-fixture';

/** A forgotten day's timeline whose person can change, with a check of what a save would send. */
function CorrectionTimelineHost(): React.JSX.Element {
  const [employeeRecordId, setEmployeeRecordId] = useState('contract-person-a');
  const [checked, setChecked] = useState('');
  const timeline = useCorrectionTimeline({
    organizationId: 'contract-organization',
    employeeRecordId,
    dateIso: '2026-10-26',
    enabled: true,
  });
  return (
    <>
      <Button type="button" onClick={() => setEmployeeRecordId('contract-person-b')}>
        Andere Person
      </Button>
      <Button
        type="button"
        onClick={() => {
          const { resolved } = timeline.validate();
          setChecked(resolved.valid ? `${resolved.segments.length} Tätigkeiten` : 'unvollständig');
        }}
      >
        Prüfen
      </Button>
      <output aria-label="Prüfergebnis">{checked}</output>
      <CorrectionTimelineFields
        timeline={timeline}
        showErrors={false}
        subjectUserId={employeeRecordId === 'contract-person-a' ? 'contract-user-a' : 'contract-user-b'}
      />
    </>
  );
}

mountFixture(
  <ContractPage>
    <CorrectionTimelineHost />
  </ContractPage>,
);
