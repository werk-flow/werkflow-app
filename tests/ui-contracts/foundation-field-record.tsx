import { useState } from 'react';
import { SectionError } from '@/components/ui/section-error';
import { FieldNext } from '@/components/shared/field-record-slots';
import { FieldRecordPage } from '@/components/shared/field-record-page';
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
  return (
    <FieldRecordPage
      title="Wärmepumpe prüfen"
      status="In Ausführung"
      goal="Prüfe den Anlagendruck."
      place="Musterstraße 1"
      quick={<Button variant="outline">Route</Button>}
      contact={contact}
      steps={<p>Arbeitsschritte</p>}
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
            {/* A failed refresh keeps the last card, disabled. */}
            <p id="anlage-1" aria-disabled="true">
              Wärmepumpe
            </p>
          </div>
        ) : (
          <p id="anlage-1">Wärmepumpe</p>
        )
      }
      order={<p>Auftragsnummer</p>}
    />
  );
}
