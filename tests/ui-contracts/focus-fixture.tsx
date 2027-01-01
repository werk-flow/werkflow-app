import { useState } from 'react';
import { SidebarProfileCard } from '@/components/sidebar/sidebar-profile-card';
import { Banner, BannerProvider, type BannerVariant } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { ListRow } from '@/components/ui/list-row';
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { FormPartsFixture, InvalidFieldsFixture } from './field-states-fixture';
import { RefusedSaveFixture } from './refused-save-fixture';

export function FocusFixture(): React.JSX.Element {
  const [banner, setBanner] = useState<BannerVariant | null>(null);
  return (
    <BannerProvider>
      <main>
        <h1>Komponentenverträge</h1>
        <section aria-label="Fokusprüfung" className="space-y-4 p-4">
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
          <Card tabIndex={0} role="button" aria-label="Auftragskarte">
            Auftrag prüfen
          </Card>
          <ListRow interactive tabIndex={0} role="button" aria-label="Auftragszeile">
            Auftrag öffnen
          </ListRow>
          <SidebarProfileCard role="admin" />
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
