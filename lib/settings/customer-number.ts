import { hasEdits } from '@/lib/ui/form-draft';
import { textRefusal } from '@/lib/datev/format';
import type { AccountingCustomer } from './customer-number-read';

type Details = Omit<NonNullable<AccountingCustomer['account']>, 'account_number' | 'version'>;
export type NumberDraft = { number: string } & {
  [K in Exclude<keyof Details, 'vat_id'>]: NonNullable<Details[K]>;
};

export function customerDetail(customer: AccountingCustomer): string | null | undefined {
  return customer.customer_number ? 'Kundennummer ' + customer.customer_number : customer.address;
}

export function accountHolderLabel(customer: AccountingCustomer): string {
  return [customer.name, customerDetail(customer)].filter(Boolean).join(' · ');
}

export function numberDraft({ account }: AccountingCustomer): NumberDraft {
  return {
    number: account?.account_number ?? '',
    holder_kind: account?.holder_kind ?? 'company',
    name: account?.name ?? '',
    first_name: account?.first_name ?? '',
    street: account?.street ?? '',
    address_addition: account?.address_addition ?? '',
    postal_code: account?.postal_code ?? '',
    city: account?.city ?? '',
    country_code: account?.country_code ?? '',
  };
}

export const countryError = 'Gib ein gültiges Länderkürzel mit zwei Buchstaben an.';
export function numberHint(length: number): string {
  if (!length) return 'Gib 5 bis 9 Ziffern an. Die erste Ziffer darf keine 0 sein.';
  const digits = ['Fünf', 'Sechs', 'Sieben', 'Acht', 'Neun'][length - 4];
  return digits + ' Ziffern, bei euch von ' + 10 ** length + ' bis ' + (7 * 10 ** length - 1) + '.';
}
export function numberProblem(number: string, length: number): string | undefined {
  if (!/^[1-9]\d{4,8}$/.test(number) || (length && (number.length !== length + 1 || Number(number[0]) > 6))) {
    return length
      ? 'Gib eine Zahl von ' + 10 ** length + ' bis ' + (7 * 10 ** length - 1) + ' an.'
      : numberHint(length);
  }
  return undefined;
}

function hasAddress(draft: NumberDraft): boolean {
  return [draft.street, draft.address_addition, draft.postal_code, draft.city, draft.country_code].some(
    (value) => value.trim(),
  );
}

export type DetailField = Exclude<keyof NumberDraft, 'holder_kind' | 'number'>;

export function detailLimits(kind: NumberDraft['holder_kind']): Record<DetailField, number> {
  return {
    name: kind === 'person' ? 30 : 50,
    first_name: 30,
    street: 36,
    address_addition: 36,
    postal_code: 10,
    city: 30,
    country_code: 2,
  };
}

export function detailErrors(draft: NumberDraft): Record<string, string> {
  const errors: Record<string, string> = {};
  const person = draft.holder_kind === 'person';
  const limits = detailLimits(draft.holder_kind);
  if (person && !draft.name.trim()) errors.name = 'Gib den Nachnamen an.';
  function check(field: 'name' | 'first_name' | 'street' | 'address_addition' | 'city') {
    const limit = limits[field];
    const refusal = textRefusal(draft[field], limit);
    if (refusal)
      errors[field] =
        refusal === 'too_long'
          ? 'Gib höchstens ' + limit + ' Zeichen ein.'
          : 'DATEV kann eines der Zeichen nicht lesen.';
  }
  check('name');
  if (person) check('first_name');
  check('street');
  check('address_addition');
  if (!/^\d*$/.test(draft.postal_code) || draft.postal_code.length > limits.postal_code)
    errors.postal_code = 'Gib höchstens ' + limits.postal_code + ' Ziffern an.';
  check('city');
  const country = draft.country_code.trim();
  if (hasAddress(draft) && (country.length !== limits.country_code || !/^[a-zA-Z]+$/.test(country)))
    errors.country_code = countryError;
  return errors;
}

export function changedDetails(
  customer: AccountingCustomer,
  draft: NumberDraft,
  repair?: 'name' | 'address',
): Details | null {
  if (!hasEdits(draft, { ...numberDraft(customer), number: draft.number })) return null;
  const address = hasAddress(draft);
  const account = customer.account;
  function addressValue(key: 'street' | 'address_addition' | 'postal_code' | 'city' | 'country_code') {
    if (repair === 'name' && account) return account[key];
    if (!address) return null;
    const value = draft[key].trim();
    return key === 'country_code' ? value.toUpperCase() : value;
  }
  return {
    holder_kind: draft.holder_kind,
    name: repair === 'address' && account ? account.name : draft.name.trim() || null,
    first_name:
      repair && account
        ? account.first_name
        : draft.holder_kind === 'person'
          ? draft.first_name.trim()
          : null,
    street: addressValue('street'),
    address_addition: addressValue('address_addition'),
    postal_code: addressValue('postal_code'),
    city: addressValue('city'),
    country_code: addressValue('country_code'),
    vat_id: customer.account?.vat_id ?? null,
  };
}
