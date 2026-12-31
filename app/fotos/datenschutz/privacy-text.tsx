import type { ReactNode } from 'react';

import { SectionTitle } from '@/components/shared/section-title';
import { StandaloneScreen, StandaloneTitle } from '@/components/shared/standalone-screen';
import { BackToPhotoLinkButton } from './back-button';

const USE = [
  {
    title: 'Wofür brauchen wir Ihre Angaben?',
    text: 'Damit wir den Besuch bei Ihnen vorbereiten können: Was ist kaputt, welches Gerät ist es, was müssen wir mitbringen? Grundlage ist Art.\u00a06 Abs.\u00a01 lit.\u00a0b DSGVO: Sie haben uns um Hilfe gebeten. Für Werbung verwenden wir die Angaben nicht.',
  },
  {
    title: 'Was speichern wir?',
    text: 'Ihren Namen und Ihre Telefonnummer, Ihre Adresse, Ihr Anliegen, Ihre Antworten und Ihre Fotos, auch wenn Sie später noch etwas nachreichen. Dazu, wann Sie den Link geöffnet und alles abgeschickt haben. Ein Foto wird gespeichert, sobald Sie es ausgewählt haben. Ihre übrigen Eingaben bleiben bis zum Absenden nur in Ihrem Browser. Den Aufnahmeort, den ein Handy im Foto speichert, entfernen wir.',
  },
  {
    title: 'Müssen Sie etwas angeben?',
    text: 'Nein. Sie können uns auch anrufen. Ohne Fotos bereiten wir den Besuch nur nach Ihrer Beschreibung vor.',
  },
  {
    title: 'Prüfung der Fotos durch künstliche Intelligenz',
    text: 'Eine KI prüft, ob auf dem Foto zu erkennen ist, was wir brauchen. Vom Typenschild liest sie Hersteller, Modell und Baujahr ab, vom Display den Fehlercode. Sie bekommt nur das Foto, nicht Ihren Namen, Ihre Adresse oder Ihre Antworten. Sie entscheidet nichts über Sie. Ein Mensch im Betrieb sieht sich alles an. Fotografieren Sie bitte keine Personen und keine Papiere.',
  },
  {
    title: 'Wer bekommt die Daten?',
    text: 'Wir und die Dienstleister, die in unserem Auftrag arbeiten: WerkFlow (diese Seite und unsere Betriebssoftware) mit Supabase (Datenbank, Frankfurt), Vercel (Betrieb der Seite, Frankfurt, Protokolle auch in den USA), Cloudflare (Speicher der Fotos, EU) und Anthropic (KI, USA). Für die USA gelten EU-Standardvertragsklauseln oder das EU-US Data Privacy Framework. Eine Kopie bekommen Sie auf Anfrage.',
  },
] as const;

/** Each is one that `app_private.photo_case_retention_step` and the storage purge keep. */
const PERIODS = [
  'Fotos, die Sie nicht abschicken: bis einen Tag nach Ablauf des Links, höchstens 16 Tage nach dem letzten Link.',
  'Schicken Sie nichts ab: Ihren Namen und, wenn wir sie haben, Ihre Telefonnummer bis 90 Tage nach Ablauf des letzten Links.',
  'Wird aus Ihrer Anfrage kein Auftrag: 90 Tage, nachdem wir sie abgeschlossen haben. Länger nur, solange ein Link noch gilt oder noch etwas anderes dazugehört, zum Beispiel ein Angebot.',
  'Wird daraus ein Auftrag: so lange wie die Unterlagen zum Auftrag. Dafür gelten gesetzliche Fristen.',
  'Gelöschte Dateien verschwinden nach weiteren 8 Tagen endgültig aus dem Speicher.',
  'Die KI löscht Foto und Antwort innerhalb von 30 Tagen, außer das Gesetz oder ein Verstoß gegen ihre Nutzungsregeln verlangt mehr.',
] as const;

const BROWSER_AND_RIGHTS = [
  {
    title: 'Speicher in Ihrem Browser',
    text: 'Diese Seite setzt keine Cookies. Damit nichts verloren geht, wenn Sie die Kamera öffnen, merkt sich dieser Tab Ihre Eingaben. Schließen Sie den Tab, sind sie weg.',
  },
  {
    title: 'Ihre Rechte',
    text: 'Sie können Auskunft, Berichtigung, Löschung, Einschränkung und die Herausgabe Ihrer Daten verlangen. Rufen Sie uns dafür einfach an. Sie können sich auch bei der Datenschutzbehörde Ihres Bundeslandes beschweren.',
  },
] as const;

function PrivacySection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-1">
      <SectionTitle as="h2">{title}</SectionTitle>
      <div className="space-y-2 text-sm">{children}</div>
    </section>
  );
}

const asSection = ({ title, text }: { title: string; text: string }) => (
  <PrivacySection key={title} title={title}>
    <p>{text}</p>
  </PrivacySection>
);

/**
 * What the business tells its customer about the photos and answers, in its own voice. `business` says who that is; the
 * rest is the same for everybody and waits for nothing.
 */
export function PrivacyText({ business }: { business: ReactNode }) {
  return (
    <StandaloneScreen guest>
      <div className="w-full max-w-md space-y-6 wrap-anywhere">
        <StandaloneTitle>Datenschutz</StandaloneTitle>
        <p className="rounded-lg bg-warning-soft p-4 text-sm text-warning-soft-foreground">
          Entwurf: Dieser Text wird noch rechtlich geprüft und ergänzt.
        </p>
        <PrivacySection title="Wer ist verantwortlich?">{business}</PrivacySection>
        {USE.map(asSection)}
        <PrivacySection title="Wie lange?">
          <ul className="list-disc space-y-1 pl-5">
            {PERIODS.map((period) => (
              <li key={period}>{period}</li>
            ))}
          </ul>
          <p>Wir löschen einmal am Tag. Deshalb kann es jeweils bis zu einem Tag länger dauern.</p>
        </PrivacySection>
        {BROWSER_AND_RIGHTS.map(asSection)}
        <BackToPhotoLinkButton />
      </div>
    </StandaloneScreen>
  );
}
