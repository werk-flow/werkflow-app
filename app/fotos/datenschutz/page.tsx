import type { Metadata } from 'next';

import { SectionTitle } from '@/components/shared/section-title';
import { StandaloneScreen, StandaloneTitle } from '@/components/shared/standalone-screen';
import { BackToPhotoLinkButton } from './back-button';

export const metadata: Metadata = { title: 'Datenschutz', robots: { index: false, follow: false } };

const SECTIONS = [
  {
    title: 'Wer Ihre Angaben bekommt',
    text: 'Der Handwerksbetrieb, der Ihnen den Link oder den Code gegeben hat. Er entscheidet über Ihre Daten. WerkFlow stellt ihm diese Seite und den Speicher bereit und verarbeitet die Daten nur für ihn.',
  },
  {
    title: 'Was gespeichert wird',
    text: 'Was Sie hier eingeben: Ihre Fotos, Ihr Anliegen, Ihre Antworten, Ihre Adresse und Ihre Telefonnummer. Dazu der Name, unter dem der Betrieb den Link für Sie angelegt hat, und wann Sie den Link geöffnet und die Angaben gesendet haben. Ein Foto wird gespeichert, sobald Sie es ausgewählt haben. Alles andere bleibt bis zum Absenden nur in Ihrem Browser.',
  },
  {
    title: 'Prüfung der Fotos',
    text: 'Ein Programm prüft jedes Foto darauf, ob das Gewünschte zu erkennen ist, und liest Hersteller, Modell, Baujahr und Fehlercode ab. Das übernimmt ein Anbieter für künstliche Intelligenz im Auftrag von WerkFlow. Er bekommt das Foto. Ihren Namen, Ihre Adresse und Ihre Antworten senden wir ihm nicht mit.',
  },
  {
    title: 'Wofür',
    text: 'Damit der Betrieb den Besuch bei Ihnen vorbereiten kann. Für Werbung werden die Angaben nicht verwendet. Diese Seite setzt keine Cookies.',
  },
  {
    title: 'Ihre Rechte',
    text: 'Sie können beim Betrieb erfragen, was über Sie gespeichert ist, und verlangen, dass es berichtigt oder gelöscht wird. Rufen Sie ihn dafür einfach an.',
  },
] as const;

/** A draft in the words of the behavior: its legal text follows with werk-flow/werkflow-planning#1281. */
export default function PhotoPrivacyPage() {
  return (
    <StandaloneScreen guest>
      <div className="w-full max-w-md space-y-6 wrap-anywhere">
        <StandaloneTitle>Datenschutz</StandaloneTitle>
        <p className="rounded-lg bg-warning-soft p-4 text-sm text-warning-soft-foreground">
          Entwurf: Dieser Text wird noch rechtlich geprüft und ergänzt.
        </p>
        {SECTIONS.map(({ title, text }) => (
          <section key={title} className="space-y-1">
            <SectionTitle as="h2">{title}</SectionTitle>
            <p className="text-sm">{text}</p>
          </section>
        ))}
        <BackToPhotoLinkButton />
      </div>
    </StandaloneScreen>
  );
}
