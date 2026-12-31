import type { DictationRow } from '@/dictation/session';
import type { Refusal } from '@/text-insertion';

// The German sentences of the microphone in a multi-line field (werk-flow/werkflow-planning#707).

/** What a screen reader says for the microphone of the field `label`. */
export const dictateInto = (label: string): string => `Für „${label}“ diktieren`;
export const endDictation = (label: string): string => `Diktat für „${label}“ beenden`;

export const DICTATION_MESSAGES: Record<Exclude<DictationRow['at'], 'words'>, string> = {
  // Stands there while the phone asks its own question.
  asking: 'Du kannst hier diktieren. Deine Stimme bleibt auf diesem Gerät.',
  starting: 'Diktat startet …',
  listening: 'Sprich jetzt.',
  finishing: 'Mikrofon aus. Die letzten Wörter folgen …',
  modelMissing: 'Deutsch fehlt auf diesem Gerät. Zum Herunterladen brauchst du Internet.',
  downloading: 'Deutsch wird heruntergeladen. Das kann einige Minuten dauern. Du kannst weiter tippen.',
  downloadFailed: 'Deutsch konnte nicht heruntergeladen werden. Prüfe deine Internetverbindung.',
  ready: 'Du kannst jetzt auf Deutsch diktieren.',
  addKeyboard:
    'Deutsch fehlt. Füge unter „Einstellungen“ › „Allgemein“ › „Tastatur“ › „Tastaturen“ die deutsche Tastatur hinzu.',
  dictationOff:
    'Siri oder die Diktierfunktion ist aus. Prüfe unter „Einstellungen“ › „Allgemein“ › „Tastatur“ die Option „Diktierfunktion aktivieren“.',
  blocked: 'WerkFlow darf das Mikrofon nicht nutzen. Erlaube es in den Einstellungen.',
  refused: 'WerkFlow darf das Mikrofon nicht nutzen.',
  nothingHeard: 'Nichts verstanden.',
  interrupted: 'Das Diktat wurde unterbrochen.',
  notAvailable: 'Diktieren ist auf diesem Gerät nicht verfügbar. Du kannst weiter tippen.',
  failed: 'Das Diktat konnte nicht übernommen werden. Dein Text ist noch da.',
};

/** Why the field did not take the words, and what to do before „Diktat einfügen“. */
export function refusedWords(why: Refusal): string {
  if (why === 'full') return 'Für das Diktat ist zu wenig Platz. Kürze den Text im Feld.';
  if (why === 'locked') return 'Der Text wird gerade gespeichert. Füge das Diktat danach ein.';
  return 'Im Feld hat sich etwas geändert. Tippe dorthin, wo du das Diktat einfügen möchtest.';
}

export const DOWNLOAD_GERMAN = 'Deutsch herunterladen';
export const TRY_AGAIN = 'Erneut versuchen';
export const INSERT_WORDS = 'Diktat einfügen';
export const DROP_WORDS = 'Diktat verwerfen';
