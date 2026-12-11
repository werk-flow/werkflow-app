// The answers of the IDS Connect return address (werk-flow/werkflow-planning#736,
// design section 3, step 9). The shop's window shows them, outside the app: each
// is a fixed German page with no detail of the request, no app shell and no
// interpolated value. An unknown, used or expired token gets one and the same
// answer, so the page reveals nothing about which it was.

export type HookAnswer =
  | 'received'
  | 'empty'
  | 'method_not_allowed'
  | 'gone'
  | 'limited'
  | 'unavailable'
  | 'unconfirmed'
  | 'too_large'
  | 'unreadable';

const ANSWERS: Record<HookAnswer, { status: number; message: string; close?: true }> = {
  received: {
    status: 200,
    message: 'Warenkorb übernommen. Du kannst dieses Fenster schließen.',
    close: true,
  },
  empty: { status: 200, message: 'Der Warenkorb war leer. Du kannst dieses Fenster schließen.', close: true },
  method_not_allowed: {
    status: 405,
    message: 'Diese Adresse nimmt nur den Warenkorb aus dem Shop deines Großhändlers an.',
  },
  gone: {
    status: 410,
    message:
      'Dieser Link ist abgelaufen oder wurde schon benutzt. Dein Warenkorb liegt noch im Shop: Öffne den Shop erneut aus WerkFlow.',
  },
  limited: {
    status: 429,
    message: 'Gerade kommen zu viele Warenkörbe an. Versuch es in ein paar Minuten noch einmal.',
  },
  unavailable: {
    status: 503,
    message:
      'Der Warenkorb konnte gerade nicht gespeichert werden. Versuch es in ein paar Minuten noch einmal.',
  },
  // The store may have saved it before its answer was lost, and the link may be used up: never „try again“.
  unconfirmed: {
    status: 503,
    message:
      'WerkFlow konnte nicht bestätigen, ob dein Warenkorb angekommen ist. Öffne den Shop erneut aus WerkFlow und sende ihn noch einmal.',
  },
  too_large: { status: 413, message: 'Der Warenkorb ist zu groß.' },
  unreadable: {
    status: 400,
    message: 'Der Warenkorb konnte nicht gelesen werden. Öffne den Shop erneut aus WerkFlow.',
  },
};

// Many shops cannot close their window themselves; the page tries once.
const CLOSE_SCRIPT = '<script>window.close()</script>';

/** The fixed page of one answer, private and never cached. */
export function hookPage(answer: HookAnswer): Response {
  const { status, message, close } = ANSWERS[answer];
  const body = `<!doctype html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>WerkFlow</title></head><body><p style="font:18px/1.5 system-ui,sans-serif;margin:2rem">${message}</p>${close ? CLOSE_SCRIPT : ''}</body></html>`;
  const headers = new Headers({
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-store',
    'Referrer-Policy': 'no-referrer',
    'X-Robots-Tag': 'noindex',
  });
  if (answer === 'method_not_allowed') headers.set('Allow', 'POST');
  return new Response(body, { status, headers });
}
