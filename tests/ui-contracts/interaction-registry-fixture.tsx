import { createPortal } from 'react-dom';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { FormDisclosure } from '@/components/ui/form-disclosure';
import { Field } from '@/components/ui/field';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { PlainButton } from '@/components/ui/plain-button';
import { usePressFeedback } from '@/components/ui/press-feedback-controller';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';

function MenuFixture() {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline">Weitere Aktionen</Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent>
        <DropdownMenuItem>Bearbeiten</DropdownMenuItem>
        <DropdownMenuItem variant="destructive">Entfernen</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Real registry styles, including controls outside the employee's main region. */
export function InteractionRegistryFixture() {
  usePressFeedback();
  const [specialty, setSpecialty] = useState('');
  return (
    <>
      <section aria-label="Aktionen" className="flex flex-wrap gap-3 p-4">
        {(['default', 'secondary', 'outline', 'ghost', 'destructive', 'link'] as const).map((variant) => (
          <Button key={variant} variant={variant}>
            {variant}
          </Button>
        ))}
        <PlainButton className="rounded-md px-3 py-2">Schlichte Aktion</PlainButton>
        <FormDisclosure>
          <span>Weitere Felder</span>
        </FormDisclosure>
        <Checkbox defaultChecked aria-label="Bestätigt" />
        <Tabs defaultValue="day">
          <TabsList>
            <TabsTrigger value="day">Tag</TabsTrigger>
            <TabsTrigger value="week">Woche</TabsTrigger>
          </TabsList>
        </Tabs>
      </section>
      <section data-field-worker="" aria-label="Hauptbereich" className="p-4">
        <Field label="Name">
          <Input />
        </Field>
      </section>
      {createPortal(
        <section aria-label="Portierte Felder" className="space-y-3 p-4">
          <Button>Portal-Aktion</Button>
          <MenuFixture />
          <Input aria-label="Notiz" />
          <SearchableSelect
            ariaLabel="Fachbereich"
            searchPlaceholder="Fachbereich suchen"
            options={[
              { value: 'service', label: 'Kundendienst' },
              { value: 'installation', label: 'Montage' },
            ]}
            value={specialty}
            onChange={setSpecialty}
          />
        </section>,
        document.body,
      )}
    </>
  );
}
