// Typed fields and the characters counter (lib/ui/forgiving-input.ts,
// components/ui/field.tsx): controlled state shows what the caller's
// onChange received.
import { useState } from 'react';

import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { IBAN_KIND, PHONE_KIND } from '@/lib/ui/forgiving-input';

export function ForgivingFieldContractFixture() {
  const [phone, setPhone] = useState('');
  const [iban, setIban] = useState('');
  const [note, setNote] = useState('');
  return (
    <main>
      <h1>Komponentenverträge</h1>
      <Field label="Telefon">
        <Input kind={PHONE_KIND} value={phone} onChange={(event) => setPhone(event.target.value)} />
      </Field>
      <p data-testid="phone-state">{phone}</p>
      <Field label="IBAN">
        <Input kind={IBAN_KIND} value={iban} onChange={(event) => setIban(event.target.value)} />
      </Field>
      <Field label="Notiz">
        <Textarea maxLength={40} value={note} onChange={(event) => setNote(event.target.value)} />
      </Field>
    </main>
  );
}
