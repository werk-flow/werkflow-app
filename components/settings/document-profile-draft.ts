import { contactEmailError } from '@/lib/clients/contact-email';
import { COMPANY_TEXT_LIMITS, type CompanyProfileDetails } from '@/lib/company-profile/profile';
import { stationeryPageShortages, type MarginShortage } from '@/lib/document-rendering/page-geometry';
import { parseWholeNumberInput } from '@/lib/ui/decimal';
import { IBAN_KIND, PHONE_KIND, POSTAL_CODE_KIND } from '@/lib/ui/forgiving-input';
import type { InputKind } from '@/lib/ui/input-kind';

// The company details form's draft: every field as typed, and its parse into
// the details the save sends. Numbers stay text while typed, so a half-typed
// value is never rewritten under the cursor.

type TextFieldKey = Exclude<
  keyof CompanyProfileDetails,
  'offerValidityDays' | 'standardTaxRateBasisPoints' | 'firstPageMargins' | 'followingPageMargins'
>;

export type TextFieldDefinition = {
  key: TextFieldKey;
  label: string;
  description?: string;
  multiline?: boolean;
  autoComplete?: string;
  kind?: InputKind;
};

type FieldRow = readonly [TextFieldDefinition] | readonly [TextFieldDefinition, TextFieldDefinition];

/**
 * The text fields in the order of the form, grouped by what a letter uses them for. Two fields in one row
 * stand side by side on desktop.
 */
export const TEXT_FIELD_SECTIONS: ReadonlyArray<{ title: string; rows: readonly FieldRow[] }> = [
  {
    title: 'Firma und Anschrift',
    rows: [
      [{ key: 'companyName', label: 'Firma mit Rechtsform', autoComplete: 'organization' }],
      [{ key: 'street', label: 'Straße und Hausnummer', autoComplete: 'address-line1' }],
      [
        { key: 'postalCode', label: 'PLZ', autoComplete: 'postal-code', kind: POSTAL_CODE_KIND },
        { key: 'city', label: 'Ort', autoComplete: 'address-level2' },
      ],
    ],
  },
  {
    title: 'Kontakt',
    rows: [
      [
        { key: 'phone', label: 'Telefon', autoComplete: 'tel', kind: PHONE_KIND },
        { key: 'email', label: 'E-Mail', autoComplete: 'email' },
      ],
      [{ key: 'website', label: 'Website', autoComplete: 'url' }],
    ],
  },
  {
    title: 'Register und Steuern',
    rows: [
      [
        {
          key: 'registerCourt',
          label: 'Registergericht',
          description: 'Zum Beispiel „Amtsgericht Musterstadt“.',
        },
        { key: 'registerNumber', label: 'Registernummer', description: 'Zum Beispiel „HRB 12345“.' },
      ],
      [
        {
          key: 'managingDirectors',
          label: 'Geschäftsführung oder Inhaber',
          description: 'So, wie es im Fuß stehen soll, zum Beispiel „Geschäftsführer: Max Mustermann“.',
        },
      ],
      [
        { key: 'taxNumber', label: 'Steuernummer' },
        { key: 'vatId', label: 'USt-IdNr.' },
      ],
    ],
  },
  {
    title: 'Bankverbindung',
    rows: [
      [{ key: 'bankName', label: 'Bank' }],
      [{ key: 'iban', label: 'IBAN', kind: IBAN_KIND }],
      [{ key: 'bic', label: 'BIC' }],
    ],
  },
  {
    title: 'Neue Angebote',
    rows: [
      [
        {
          key: 'offerOpeningText',
          label: 'Einleitung',
          description: 'Steht über den Positionen. Leer bleibt der Text des Musterangebots.',
          multiline: true,
        },
      ],
      [
        {
          key: 'offerClosingText',
          label: 'Schluss',
          description: 'Steht unter der Summe, mit Gruß und Namen.',
          multiline: true,
        },
      ],
    ],
  },
];

type MarginDraft = Record<keyof CompanyProfileDetails['firstPageMargins'], string>;

export type ProfileDraft = Record<TextFieldKey, string> & {
  offerValidityDays: string;
  standardTaxRateBasisPoints: number;
  firstPageMargins: MarginDraft;
  followingPageMargins: MarginDraft;
};

export const MARGIN_SIDES = [
  { side: 'topMm', label: 'Oben', maximum: 150 },
  { side: 'rightMm', label: 'Rechts', maximum: 80 },
  { side: 'bottomMm', label: 'Unten', maximum: 150 },
  { side: 'leftMm', label: 'Links', maximum: 80 },
] as const;

export type MarginPage = 'firstPageMargins' | 'followingPageMargins';
export type MarginSide = (typeof MARGIN_SIDES)[number];
type MarginKey = MarginSide['side'];

/** The sides a margin shortage marks, and what it says there. */
const SHORTAGE_MARKS: Record<MarginShortage, { sides: readonly MarginKey[]; message: string }> = {
  width: {
    sides: ['rightMm', 'leftMm'],
    message: 'Links und rechts lassen zusammen zu wenig Platz für das Angebot.',
  },
  height: {
    sides: ['topMm', 'bottomMm'],
    message: 'Oben und unten lassen zusammen zu wenig Platz für das Angebot.',
  },
  info_block: {
    sides: ['rightMm'],
    message: 'Rechts bleibt so zu wenig Platz für die Angaben neben der Anschrift.',
  },
};

/** The control id of a field, stable so an invalid submit can focus it. */
export const fieldId = (key: string, side?: string) => `company-profile-${key}${side ? `-${side}` : ''}`;

function marginDraft(margins: CompanyProfileDetails['firstPageMargins']): MarginDraft {
  return {
    topMm: String(margins.topMm),
    rightMm: String(margins.rightMm),
    bottomMm: String(margins.bottomMm),
    leftMm: String(margins.leftMm),
  };
}

export function profileDraftOf(details: CompanyProfileDetails): ProfileDraft {
  return {
    ...details,
    offerValidityDays: String(details.offerValidityDays),
    firstPageMargins: marginDraft(details.firstPageMargins),
    followingPageMargins: marginDraft(details.followingPageMargins),
  };
}

/** The margin pages the form hides for this stationery: a page without stationery shows no margins. */
export function hiddenMarginPages(stationery: { first: boolean; following: boolean }): MarginPage[] {
  if (!stationery.first) return ['firstPageMargins', 'followingPageMargins'];
  return stationery.following ? [] : ['followingPageMargins'];
}

/** The draft with the saved margins of these pages, and the errors without their fields. */
export function withSavedMargins(
  draft: ProfileDraft,
  errors: Record<string, string>,
  details: CompanyProfileDetails,
  pages: readonly MarginPage[],
): { draft: ProfileDraft; errors: Record<string, string> } {
  const restored = { ...draft };
  for (const page of pages) restored[page] = marginDraft(details[page]);
  const fields = new Set(pages.flatMap((page) => MARGIN_SIDES.map(({ side }) => fieldId(page, side))));
  return {
    draft: restored,
    errors: Object.fromEntries(Object.entries(errors).filter(([id]) => !fields.has(id))),
  };
}

type ParsedDraft =
  | { kind: 'valid'; details: CompanyProfileDetails }
  | { kind: 'invalid'; errors: Record<string, string> };

/** The details of a valid draft, or the message of each invalid field by its control id. */
export function parseDraft(draft: ProfileDraft): ParsedDraft {
  const errors: Record<string, string> = {};
  // In the order of the form, so an invalid submit focuses the first marked field.
  for (const { key } of TEXT_FIELD_SECTIONS.flatMap((section) => section.rows.flat())) {
    const emailError = key === 'email' && contactEmailError(draft.email);
    if (emailError) errors[fieldId(key)] = emailError;
    const limit = COMPANY_TEXT_LIMITS[key];
    if (draft[key].trim().length > limit) errors[fieldId(key)] = `Höchstens ${limit} Zeichen.`;
  }
  const validity = parseWholeNumberInput(draft.offerValidityDays, 1, 365);
  if (validity === null) errors[fieldId('offerValidityDays')] = 'Gib eine Zahl von 1 bis 365 ein.';
  const margins = (page: MarginPage) => {
    const parsed = { topMm: 0, rightMm: 0, bottomMm: 0, leftMm: 0 };
    let complete = true;
    for (const { side, maximum } of MARGIN_SIDES) {
      const value = parseWholeNumberInput(draft[page][side], 0, maximum);
      if (value === null) {
        errors[fieldId(page, side)] = `Gib einen Rand von 0 bis ${maximum} mm ein.`;
        complete = false;
      } else parsed[side] = value;
    }
    if (!complete) return parsed;
    // Margins that each fit can still leave the page too little room together,
    // which the save refuses too: mark the sides at fault, in the form's order.
    const marks = new Map<MarginKey, string>();
    const shortages = stationeryPageShortages(
      page === 'firstPageMargins' ? 'firstPage' : 'followingPages',
      parsed,
    );
    for (const shortage of shortages) {
      const { sides, message } = SHORTAGE_MARKS[shortage];
      for (const side of sides) if (!marks.has(side)) marks.set(side, message);
    }
    for (const { side } of MARGIN_SIDES) {
      const message = marks.get(side);
      if (message) errors[fieldId(page, side)] = message;
    }
    return parsed;
  };
  const firstPageMargins = margins('firstPageMargins');
  const followingPageMargins = margins('followingPageMargins');
  if (validity === null || Object.keys(errors).length > 0) return { kind: 'invalid', errors };
  const text = (key: TextFieldKey) => draft[key].trim();
  return {
    kind: 'valid',
    details: {
      companyName: text('companyName'),
      street: text('street'),
      postalCode: text('postalCode'),
      city: text('city'),
      phone: text('phone'),
      email: text('email'),
      website: text('website'),
      registerCourt: text('registerCourt'),
      registerNumber: text('registerNumber'),
      managingDirectors: text('managingDirectors'),
      taxNumber: text('taxNumber'),
      vatId: text('vatId'),
      bankName: text('bankName'),
      iban: text('iban'),
      bic: text('bic'),
      offerOpeningText: text('offerOpeningText'),
      offerClosingText: text('offerClosingText'),
      offerValidityDays: validity,
      standardTaxRateBasisPoints: draft.standardTaxRateBasisPoints,
      firstPageMargins,
      followingPageMargins,
    },
  };
}
