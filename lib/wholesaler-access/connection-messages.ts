// The German sentence of each wholesaler-login refusal. Kept apart from the
// schemas, so the settings form loads no validation library into the client.

export const WHOLESALER_ACCESS_KEY_MISSING_MESSAGE =
  'Zugangsdaten können in dieser Umgebung nicht gespeichert werden.';

export const WHOLESALER_CONNECTION_MESSAGES: Readonly<Record<string, string>> = {
  access_key_missing: WHOLESALER_ACCESS_KEY_MISSING_MESSAGE,
  unknown_wholesaler: 'Diesen Großhändler bietet WerkFlow hier nicht an.',
  password_required: 'Gib das Passwort für diesen Zugang ein.',
  login_too_long:
    'Der Shop dieses Großhändlers nimmt Benutzername, Kundennummer und Passwort mit höchstens 50 Zeichen an. Kürze die längere Angabe.',
  supplier_exists: 'Einen Lieferanten mit diesem Namen gibt es schon. Wähle ihn in der Liste aus.',
  supplier_connected: 'Dieser Lieferant hat schon einen anderen Großhändler-Zugang.',
  supplier_not_found: 'Der Lieferant wurde nicht gefunden. Lade die Seite neu.',
  supplier_fixed: 'Der Zugang hat sich inzwischen geändert. Lade die Seite neu.',
  connection_changed: 'Der Zugang hat sich inzwischen geändert. Lade die Seite neu.',
};
