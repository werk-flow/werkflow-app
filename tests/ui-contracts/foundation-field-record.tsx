import { FieldNext } from '@/components/shared/field-record-slots';
import { FieldRecordPage } from '@/components/shared/field-record-page';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

export function FieldRecordFixture({
  contact = <p>Kontakt</p>,
  execution,
}: {
  contact?: React.ReactNode;
  execution?: React.ReactNode;
}) {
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
      details={<p id="anlage-1">Wärmepumpe</p>}
      order={<p>Auftragsnummer</p>}
    />
  );
}
