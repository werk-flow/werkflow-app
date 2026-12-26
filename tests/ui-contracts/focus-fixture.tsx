import { useState } from 'react';
import { SidebarProfileCard } from '@/components/sidebar/sidebar-profile-card';
import { Banner, BannerProvider, type BannerVariant } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { DatePicker } from '@/components/ui/date-picker';
import { TimeInput } from '@/components/ui/time-input';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { InputOTP, InputOTPGroup, InputOTPSlot } from '@/components/ui/input-otp';
import { ListRow } from '@/components/ui/list-row';
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { focusFirstInvalidField } from '@/lib/ui/field-validation';
import { FormPartsFixture, InvalidFieldsFixture } from './field-states-fixture';
import { RefusedSaveFixture } from './refused-save-fixture';

export function FocusFixture(): React.JSX.Element {
  const [invalid, setInvalid] = useState(false);
  const [date, setDate] = useState<Date | undefined>(new Date('2026-12-10T12:00:00Z'));
  const [time, setTime] = useState('09:00');
  const [banner, setBanner] = useState<BannerVariant | null>(null);
  return (
    <BannerProvider>
      <main>
        <h1>Komponentenverträge</h1>
        <section aria-label="Fokusprüfung" className="space-y-4 p-4">
          <Button variant="outline">Fokus starten</Button>
          <Input aria-label="Fokusfeld" />
          <Textarea aria-label="Fokusnotiz" />
          <Select>
            <SelectTrigger aria-label="Fokusauswahl">
              <SelectValue placeholder="Auswählen" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="one">Eins</SelectItem>
            </SelectContent>
          </Select>
          <InputOTP aria-label="Bestätigungscode" maxLength={2}>
            <InputOTPGroup>
              <InputOTPSlot index={0} data-code-character="first" />
              <InputOTPSlot index={1} />
            </InputOTPGroup>
          </InputOTP>
          <Card tabIndex={0} role="button" aria-label="Auftragskarte">
            Auftrag prüfen
          </Card>
          <ListRow interactive tabIndex={0} role="button" aria-label="Auftragszeile">
            Auftrag öffnen
          </ListRow>
          <SidebarProfileCard role="admin" />
          <Button variant="outline" onClick={() => setInvalid(true)}>
            Fehler markieren
          </Button>
          <Field
            htmlFor="focus-invalid"
            label="Fehlerfeld"
            error={invalid ? 'Gib eine Bezeichnung ein.' : undefined}
          >
            <Input />
          </Field>
          <Button
            variant="outline"
            onClick={() => focusFirstInvalidField({ 'focus-invalid': 'Gib eine Bezeichnung ein.' })}
          >
            Fehler zeigen
          </Button>
          <Button variant="outline">Fokusziel</Button>
          <Field htmlFor="focus-date" label="Fehlerdatum" error="Prüfe das Datum.">
            <DatePicker value={date} onChange={setDate} />
          </Field>
          <Button
            variant="outline"
            onClick={() => focusFirstInvalidField({ 'focus-date': 'Prüfe das Datum.' })}
          >
            Datum prüfen
          </Button>
          <Field htmlFor="focus-time" label="Fehlerzeit" error="Prüfe die Uhrzeit.">
            <TimeInput value={time} onChange={setTime} />
          </Field>
          <Button
            variant="outline"
            onClick={() => focusFirstInvalidField({ 'focus-time': 'Prüfe die Uhrzeit.' })}
          >
            Uhrzeit prüfen
          </Button>
          <Button variant="outline" onClick={() => setBanner('error')}>
            Fehlerhinweis zeigen
          </Button>
          <Button variant="outline" onClick={() => setBanner('info')}>
            Infohinweis zeigen
          </Button>
          {banner && (
            <Banner
              banner={{ id: 1, variant: banner, message: 'Prüfe deine Angaben.' }}
              onDismiss={() => setBanner(null)}
            />
          )}
        </section>
        <InvalidFieldsFixture />
        <FormPartsFixture />
        <RefusedSaveFixture />
      </main>
    </BannerProvider>
  );
}
