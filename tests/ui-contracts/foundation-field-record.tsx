import { useState } from 'react';
import { JobInstructionItemsCard } from '@/components/auftraege/instructions/job-instruction-items-card';
import { BannerProvider } from '@/components/ui/banner';
import { SectionError } from '@/components/ui/section-error';
import { instructionSteps } from './instruction-service-boundaries';
import { FieldNext } from '@/components/shared/field-record-slots';
import { FieldRecordPage } from '@/components/shared/field-record-page';
import { fieldVisitPlace } from '@/components/shared/field-record-visit';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

export function FieldRecordFixture({
  contact = <p>Kontakt</p>,
  execution,
  failed = false,
}: {
  contact?: React.ReactNode;
  execution?: React.ReactNode;
  failed?: boolean;
}) {
  const [unavailable, setUnavailable] = useState(failed);
  const author = { userId: 'user-1', firstName: 'Anne', lastName: null, email: null, avatarPath: null };
  return (
    <FieldRecordPage
      title="Wärmepumpe prüfen"
      status="In Ausführung"
      goal="Prüfe den Anlagendruck."
      place={fieldVisitPlace({ address: 'Musterstraße 1', copy: null, access: null })}
      quick={<Button variant="outline">Route</Button>}
      contact={contact}
      steps={
        failed ? (
          <BannerProvider>
            <JobInstructionItemsCard
              jobId="job-1"
              initialItems={instructionSteps.map((item) => ({
                ...item,
                creator: author,
                lastStatusChangedAt: item.createdAt,
                lastStatusChangedByProfile: { ...author, firstName: 'Otto' },
              }))}
              isAdminOrManager={false}
              currentUserActor={author}
            />
          </BannerProvider>
        ) : (
          <p>Arbeitsschritte</p>
        )
      }
      photos={<Button variant="ghost">Foto</Button>}
      material={<p>Material</p>}
      proofs={<Input aria-label="Notiz" />}
      execution={
        execution ?? (
          <FieldNext>
            <Button size="form-submit">Einsatz abschließen</Button>
          </FieldNext>
        )
      }
      time={<Button variant="outline">Arbeitszeit beenden</Button>}
      details={
        unavailable ? (
          <div id="anlagen">
            <SectionError title="Anlagendaten nicht verfügbar" onRetry={() => setUnavailable(false)} />
          </div>
        ) : (
          <p id="anlage-1">Wärmepumpe</p>
        )
      }
      order={<p>Auftragsnummer</p>}
    />
  );
}
