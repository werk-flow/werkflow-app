import { useState } from 'react';
import { SidebarProfileCard } from '@/components/sidebar/sidebar-profile-card';
import { BannerProvider } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { InputOTP, InputOTPGroup, InputOTPSlot } from '@/components/ui/input-otp';
import { ListRow } from '@/components/ui/list-row';
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { focusFirstInvalidField } from '@/lib/ui/field-validation';

export function FocusFixture(): React.JSX.Element {
  const [invalid, setInvalid] = useState(false);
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
          <SidebarProfileCard />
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
        </section>
      </main>
    </BannerProvider>
  );
}
