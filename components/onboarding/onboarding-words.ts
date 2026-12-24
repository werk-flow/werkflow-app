// The words of the onboarding pages that their loading pages hold as well, so both wrap alike.

export type OnboardingHead = { title: string; lead: string };

export const START_HEAD: OnboardingHead = {
  title: 'Willkommen bei WerkFlow',
  lead: 'Wie möchtest du starten?',
};

export const START_CHOICES = {
  create: {
    title: 'Organisation erstellen',
    text: 'Werde Admin und erstelle deine eigene Organisation. Lade Mitarbeiter ein und verwalte dein Team.',
    action: 'Admin werden',
  },
  join: {
    title: 'Organisation beitreten',
    text: 'Du hast einen Organisationscode? Tritt einer bestehenden Organisation bei.',
    action: 'Beitreten',
  },
};

export const START_HINT = 'Du kannst später weitere Organisationen erstellen oder beitreten.';

export const JOIN_HEAD: OnboardingHead = {
  title: 'Organisation beitreten',
  lead: 'Gib den Organisationscode ein, den du von deinem Admin erhalten hast. Ein Admin oder das Büro deiner Organisation gibt deine Anfrage frei.',
};

export const CREATE_HEAD: OnboardingHead = {
  title: 'Lass uns deine Organisation erstellen',
  lead: 'Gib deiner Organisation einen Namen. Du kannst ihn später jederzeit ändern.',
};

export const PRESTART_HEAD: OnboardingHead = {
  title: 'Dein Start bei WerkFlow',
  lead: 'Dein vollständiger Organisationszugang beginnt zum geplanten Zeitpunkt. Bis dahin kannst du nur deine freigegebenen Unterlagen und Aufgaben bearbeiten.',
};
