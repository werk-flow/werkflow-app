import { AI_PRODUCT_NAME } from '@/lib/ai/name';

// The fixed words of the settings cards. A card and its skeleton
// (components/loading-states/settings-section-skeletons.tsx) both read them
// here: the words decide how tall the card is, and they are known before the
// card's data.

export const SETTINGS_CARDS = {
  avatar: {
    title: 'Profilbild',
    description:
      'Lade ein Bild hoch und passe den Ausschnitt vor dem Speichern genau so an, wie es später in der App erscheinen soll.',
  },
  displayName: {
    title: 'Anzeigename',
    description: 'Diese Angaben erscheinen in der Sidebar und an weiteren Stellen der App als dein Name.',
  },
  email: {
    title: 'E-Mail-Adresse',
    description:
      'Verifiziere zuerst deine aktuelle Adresse, hinterlege danach die neue E-Mail-Adresse und bestätige sie mit einem zweiten Code.',
  },
  password: {
    title: 'Passwort',
    description:
      'Bestätige zuerst dein aktuelles Passwort und hinterlege danach ein neues. Wenn du dein aktuelles Passwort nicht mehr kennst, kannst du den bestehenden Zurücksetzen-Flow verwenden.',
  },
  accountDeletion: {
    title: 'Konto löschen',
    description: 'So läuft es ab, wenn du dein Konto bei WerkFlow löschen lassen willst.',
  },
  jobColumns: {
    title: 'Sichtbare Spalten',
    description: 'Entscheide pro Organisation selbst, welche Spalten deine Aufträge-Tabelle zeigen soll.',
  },
  maintenanceLookahead: {
    title: 'Fällige Wartungen',
    description:
      'Lege fest, wie früh offene Wartungen in Aufgaben erscheinen. Die Auswahl gilt für deine ganze Organisation.',
  },
  organizationDetails: {
    title: 'Organisationsdetails',
    description: 'Die wichtigsten Stammdaten deiner aktiven Organisation auf einen Blick.',
  },
  organizationGeneral: {
    title: 'Allgemeine Angaben',
    description: 'Admins können den Organisationsnamen und den Code für den Beitritt pflegen.',
  },
  ai: {
    title: AI_PRODUCT_NAME,
    description:
      'Der KI-Assistent arbeitet nur mit den Rechten der Person, die ihn nutzt. Chats sind privat: Niemand sonst kann sie lesen, auch kein Admin. Nach 12 Monaten werden sie gelöscht.',
  },
  dangerZone: {
    title: 'Gefahrenzone',
    description: 'Löscht die Organisation dauerhaft inklusive Mitgliedschaften und Einladungen.',
  },
  letterhead: {
    title: 'Logo und Briefpapier',
    description:
      'Mit Briefpapier druckt WerkFlow keinen eigenen Briefkopf und keinen Fuß, denn beides steht auf deinem Briefpapier. Eine Datei wird gespeichert, sobald du sie auswählst.',
  },
  sampleOffer: {
    title: 'Musterangebot',
    description:
      'So kommt ein Angebot als PDF bei deinen Kunden an: mit deinen Firmenangaben, deinem Logo oder Briefpapier, einem erfundenen Kunden und erfundenen Preisen.',
  },
  numberSeries: {
    title: 'Nummernkreise',
    description:
      'Jeder Nummernkreis vergibt seine Nummern lückenlos und nur einmal. Einen neuen Nummernkreis startest du mit der nächsten Nummer deiner bisherigen Software.',
  },
  kindSeries: {
    title: 'Nummernkreis je Rechnungsart',
    description:
      'Jede Rechnung erhält ihre Nummer aus dem Nummernkreis ihrer Art. Eine Stornorechnung bleibt im Nummernkreis der Rechnung, die sie storniert.',
  },
  paymentTerms: { title: 'Zahlungsbedingungen für neue Entwürfe' },
  invoiceRelease: { title: 'Freigabe' },
  organizationExport: {
    title: 'Organisation exportieren',
    description:
      'Lade alle Daten deiner Organisation herunter: jeden Datensatz als Tabelle für Excel, ein Verzeichnis aller Dokumente und jede Originaldatei mit allen Versionen, auch die Personalakten.',
  },
} as const;

/** Label, required marker and helper text of the cards' fields: the props `Field` and its skeleton share. */
export const SETTINGS_FIELDS = {
  firstName: { label: 'Vorname', required: true },
  lastName: { label: 'Nachname', required: true },
  maintenanceLookahead: {
    label: 'Fällige Wartungen anzeigen',
    description: 'Tage im Voraus, von 1 bis 90. Überfällige Wartungen bleiben sichtbar.',
  },
  organizationName: {
    label: 'Name der Organisation',
    required: true,
    description: 'Pro Admin darf jeder Organisationsname nur einmal vergeben sein.',
  },
  organizationCode: {
    label: 'Organisationscode',
    required: true,
    description:
      'Dieser Code muss organisationsweit eindeutig sein, damit neue Nutzer gezielt beitreten können.',
  },
  paymentDueDays: { label: 'Zahlungsziel in Tagen', required: true },
  discountPercent: { label: 'Skonto in %' },
  discountDays: { label: 'Skontofrist in Tagen' },
} as const;

/** What the AI card says until WerkFlow releases WerkFlow KI to the organization. */
export const AI_NOT_RELEASED = `${AI_PRODUCT_NAME} ist für deine Organisation noch nicht freigeschaltet.`;

/** The link from the organization settings to what WerkFlow KI knows about the organization. */
export const ORGANIZATION_MEMORY_LINK = `Was ${AI_PRODUCT_NAME} über den Betrieb weiß`;
