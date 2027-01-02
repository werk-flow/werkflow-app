import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { FileInput } from '@/components/ui/file-input';
import { DatePicker } from '@/components/ui/date-picker';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { SearchInput } from '@/components/ui/search-input';
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from '@/components/ui/select';
import { SearchableMultiSelect, SearchableSelect } from '@/components/ui/searchable-select';
import { TimeInput } from '@/components/ui/time-input';
import { mountFixture } from '../mount-fixture';

function DismissFixture() {
  const [attachment, setAttachment] = useState<File | null>(null);
  const [open, setOpen] = useState(false);
  const [saved, setSaved] = useState(false);
  const [search, setSearch] = useState('');
  const [value, setValue] = useState('1');
  const [kind, setKind] = useState('Montage');
  const [crew, setCrew] = useState<string[]>([]);
  const [date, setDate] = useState<Date>();
  const [time, setTime] = useState('08:00');
  return (
    <>
      <h1>Komponentenverträge</h1>
      <Button onClick={() => setOpen(true)}>Bearbeiten</Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent dismissal={saved ? 'saved' : undefined}>
          <DialogTitle>Termin</DialogTitle>
          <DialogDescription>Wähle einen Kunden und ein Datum.</DialogDescription>
          <form>
            <SearchInput aria-label="Filter" value={search} onValueChange={setSearch} />
            <Select value={kind} onValueChange={setKind}>
              <SelectTrigger aria-label="Art">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="Montage">Montage</SelectItem>
                <SelectItem value="Wartung">Wartung</SelectItem>
              </SelectContent>
            </Select>
            <Button type="button" onClick={() => setKind('Wartung')}>
              Vorgabe laden
            </Button>
            <SearchableMultiSelect
              ariaLabel="Team"
              options={[{ value: 'a', label: 'Erika' }]}
              selectedIds={crew}
              onSelectionChange={setCrew}
            />
            <SearchableSelect
              ariaLabel="Kunde"
              options={[
                { value: '1', label: 'Muster' },
                { value: '2', label: 'Beispiel' },
              ]}
              value={value}
              onChange={setValue}
            />
            <DatePicker value={date} onChange={setDate} />
            <TimeInput value={time} onChange={setTime} />
            <Input aria-label="Notiz" />
            <Checkbox aria-label="Erinnerung" />
            <FileInput
              buttonLabel="Anhang wählen"
              fileName={attachment?.name ?? null}
              onSelect={setAttachment}
            />
            <Button type="button" onClick={() => setSaved(true)}>
              {saved ? 'Gespeichert' : 'Speichern'}
            </Button>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}

mountFixture(<DismissFixture />);
