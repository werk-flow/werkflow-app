import { createHash } from 'node:crypto';
import { escapeHtml } from '@/lib/format/html';
import {
  buildIdsLaunchContentSecurityPolicy,
  IDS_REFUSAL_CONTENT_SECURITY_POLICY,
} from '@/lib/security/csp-report';

// The pages /api/ids/shop answers in the new window (werk-flow/werkflow-planning#904,
// design section 2 on #736). The launch page is a fixed document with no React
// and no app shell: one form that posts the login fields to the wholesaler's
// shop and submits itself through one constant script, under its own policy.
// It carries the shop password when the wholesaler's entry fills it in (owner,
// Owner queue 10 on werk-flow/werkflow-planning#15): this response is the only
// place the password leaves the server, it is never cached, and nothing logs it.
// The refusal pages say what went wrong in one fixed German sentence.

/** One hidden field of the opening form. */
export type LaunchField = { name: string; value: string };

const SUBMIT_SCRIPT = "document.getElementById('ids-shop').submit()";
/** The script's hash, the only script the launch policy allows. */
const SUBMIT_SCRIPT_HASH = createHash('sha256').update(SUBMIT_SCRIPT).digest('base64');

/** Every interpolated value passes through escapeHtml. */
function textPage(heading: string, body: string): string {
  return `<!doctype html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><meta name="referrer" content="no-referrer"><title>WerkFlow</title></head><body><h1>${escapeHtml(heading)}</h1>${body}</body></html>`;
}

function headers(policy: string): Headers {
  return new Headers({
    'Content-Type': 'text/html; charset=utf-8',
    'Content-Security-Policy': policy,
    'Cache-Control': 'no-store',
    'Referrer-Policy': 'no-referrer',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'X-Robots-Tag': 'noindex',
  });
}

/**
 * The page that opens the shop: a form posting `fields` as multipart UTF-8 to
 * `shopUrl`, submitted by the one allowed script, with „Weiter zum Shop“ for a
 * browser without scripts. The policy lets the form post only to the shop's origin.
 */
export function launchPage({
  shopUrl,
  shopName,
  fields,
}: {
  shopUrl: string;
  shopName: string;
  fields: readonly LaunchField[];
}): Response {
  const inputs = fields
    .map(({ name, value }) => `<input type="hidden" name="${escapeHtml(name)}" value="${escapeHtml(value)}">`)
    .join('');
  const form = `<form id="ids-shop" method="post" enctype="multipart/form-data" accept-charset="UTF-8" action="${escapeHtml(shopUrl)}">${inputs}<noscript><button type="submit">Weiter zum Shop</button></noscript></form><script>${SUBMIT_SCRIPT}</script>`;
  return new Response(textPage(`Der Shop von ${shopName} wird geöffnet …`, form), {
    status: 200,
    headers: headers(buildIdsLaunchContentSecurityPolicy(new URL(shopUrl).origin, SUBMIT_SCRIPT_HASH)),
  });
}

export type ShopRefusal =
  | 'method_not_allowed'
  | 'cross_site'
  | 'not_authenticated'
  | 'not_authorized'
  | 'invalid_input'
  | 'limited'
  | 'unavailable'
  | 'not_connected'
  | 'password_missing'
  | 'login_too_long'
  | 'target_not_found'
  | 'work_cancelled';

const SETTINGS = 'Ein Admin richtet ihn unter Einstellungen → Großhändler ein.';

const REFUSALS: Record<ShopRefusal, { status: number; message: string }> = {
  method_not_allowed: { status: 405, message: 'Diese Adresse öffnet den Shop nur aus WerkFlow heraus.' },
  cross_site: { status: 403, message: 'Diese Adresse öffnet den Shop nur aus WerkFlow heraus.' },
  not_authenticated: {
    status: 401,
    message: 'Du bist nicht mehr angemeldet. Melde dich in WerkFlow an und öffne den Shop von dort erneut.',
  },
  not_authorized: { status: 403, message: 'Den Shop eines Großhändlers öffnen nur Admin und Büro.' },
  invalid_input: {
    status: 400,
    message: 'Die Anfrage war unvollständig. Schließe dieses Fenster und öffne den Shop erneut aus WerkFlow.',
  },
  limited: {
    status: 429,
    message: 'Du hast den Shop in der letzten Stunde sehr oft geöffnet. Versuch es später noch einmal.',
  },
  unavailable: {
    status: 503,
    message: 'Der Shop konnte gerade nicht geöffnet werden. Versuch es in ein paar Minuten noch einmal.',
  },
  not_connected: { status: 409, message: `Für diesen Großhändler ist kein Zugang eingerichtet. ${SETTINGS}` },
  password_missing: {
    status: 409,
    message:
      'Für diesen Zugang ist kein Passwort gespeichert. Ein Admin trägt es unter Einstellungen → Großhändler ein.',
  },
  login_too_long: {
    status: 409,
    message:
      'Eine Angabe des Großhändler-Zugangs ist länger als die 50 Zeichen, die der Shop annimmt. Ein Admin kürzt sie unter Einstellungen → Großhändler.',
  },
  target_not_found: {
    status: 404,
    message:
      'Den Auftrag, das Projekt oder das Lager gibt es nicht mehr. Wähle in WerkFlow ein anderes Ziel.',
  },
  work_cancelled: {
    status: 409,
    message: 'Diese Arbeit ist abgebrochen. Für sie lässt sich nichts mehr bestellen.',
  },
};

/** The fixed page of one refusal: no value of the request, no form, no script. */
export function shopRefusalPage(refusal: ShopRefusal): Response {
  const { status, message } = REFUSALS[refusal];
  return new Response(textPage('Der Shop konnte nicht geöffnet werden', `<p>${escapeHtml(message)}</p>`), {
    status,
    headers: headers(IDS_REFUSAL_CONTENT_SECURITY_POLICY),
  });
}
