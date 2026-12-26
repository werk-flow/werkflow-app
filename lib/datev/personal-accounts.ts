import { PERSONAL_ACCOUNT_COLUMNS } from './columns';
import {
  clientRefusals,
  datevFileBytes,
  textRefusal,
  type DatevClient,
  type DatevClientField,
  type DatevFileResult,
  type DatevRefusal,
  type DatevRefusalCode,
  type DatevRow,
} from './format';

const PERSONAL_ACCOUNTS = {
  category: 16,
  name: 'Debitoren/Kreditoren',
  version: 5,
  columns: PERSONAL_ACCOUNT_COLUMNS,
};

/** A customer's or supplier's account. Importing it creates the account or updates it. */
export type DatevPersonalAccount = {
  /** One digit more than a G/L account. */
  account: string;
  holder: { kind: 'company'; name: string } | { kind: 'person'; lastName: string; firstName: string };
  address: {
    street: string;
    /** A second address line, such as `z. Hd.`; empty when there is none. */
    addition: string;
    /** Digits only, abroad too. */
    postalCode: string;
    city: string;
    /** ISO 3166-1 alpha-2, for example `DE`. */
    countryCode: string;
  } | null;
  /** With its country prefix, for example `DE123456789`; Greece is `EL`. */
  vatId: string | null;
};

export type DatevPersonalAccounts = DatevClient & { accounts: readonly DatevPersonalAccount[] };

type PersonalAccountField =
  | DatevClientField
  | 'accounts'
  | 'account'
  | 'name'
  | 'lastName'
  | 'firstName'
  | keyof NonNullable<DatevPersonalAccount['address']>
  | 'vatId';
type FieldCheck = [PersonalAccountField, DatevRefusalCode | null];

function personalAccountRefusal(account: string, accountLength: number): DatevRefusalCode | null {
  if (account === '') return 'missing';
  if (!/^\d+$/.test(account)) return 'character_not_allowed';
  return account.length === accountLength + 1 && !account.startsWith('0') ? null : 'wrong_account_length';
}

const requiredTextRefusal = (text: string, maxLength: number): DatevRefusalCode | null =>
  text.trim() === '' ? 'missing' : textRefusal(text, maxLength);

function holderChecks(holder: DatevPersonalAccount['holder']): FieldCheck[] {
  if (holder.kind === 'company') return [['name', requiredTextRefusal(holder.name, 50)]];
  return [
    ['lastName', requiredTextRefusal(holder.lastName, 30)],
    ['firstName', textRefusal(holder.firstName, 30)],
  ];
}

function addressChecks(address: DatevPersonalAccount['address']): FieldCheck[] {
  if (!address) return [];
  return [
    ['street', textRefusal(address.street, 36)],
    ['addition', textRefusal(address.addition, 36)],
    [
      'postalCode',
      /^\d*$/.test(address.postalCode) ? textRefusal(address.postalCode, 10) : 'character_not_allowed',
    ],
    ['city', textRefusal(address.city, 30)],
    ['countryCode', /^[A-Z]{2}$/.test(address.countryCode) ? null : 'invalid_country_code'],
  ];
}

function accountChecks(account: DatevPersonalAccount, accountLength: number): FieldCheck[] {
  const vatIdFits = account.vatId === null || /^(?!GR)[A-Z]{2}[!-~]{1,13}$/.test(account.vatId);
  return [
    ['account', personalAccountRefusal(account.account, accountLength)],
    ...holderChecks(account.holder),
    ...addressChecks(account.address),
    ['vatId', vatIdFits ? null : 'invalid_vat_id'],
  ];
}

function fileRefusals(file: DatevPersonalAccounts): DatevRefusal<PersonalAccountField>[] {
  const refusals: DatevRefusal<PersonalAccountField>[] = [...clientRefusals(file)];
  if (file.accounts.length === 0) refusals.push({ code: 'missing', field: 'accounts', row: null });
  // The accounts are read against the header, so a header that does not fit is reported alone.
  if (refusals.length > 0) return refusals;
  const seen = new Set<string>();
  file.accounts.forEach((account, row) => {
    for (const [field, code] of accountChecks(account, file.accountLength))
      if (code) refusals.push({ code, field, row });
    if (seen.has(account.account)) refusals.push({ code: 'duplicate_account', field: 'account', row });
    seen.add(account.account);
  });
  return refusals;
}

function accountRow({ account, holder, address, vatId }: DatevPersonalAccount): DatevRow {
  const isCompany = holder.kind === 'company';
  return {
    Konto: account,
    'Name (Adressattyp Unternehmen)': isCompany ? holder.name : '',
    'Name (Adressattyp natürl. Person)': isCompany ? '' : holder.lastName,
    'Vorname (Adressattyp natürl. Person)': isCompany ? '' : holder.firstName,
    Adressattyp: isCompany ? '2' : '1',
    'EU-Land': vatId?.slice(0, 2) ?? '',
    'EU-UStID': vatId?.slice(2) ?? '',
    Straße: address?.street ?? '',
    Postleitzahl: address?.postalCode ?? '',
    Ort: address?.city ?? '',
    Land: address?.countryCode ?? '',
    Adresszusatz: address?.addition ?? '',
    'Kennz. Korrespondenzadresse': address ? '1' : '',
  };
}

/** The Debitoren/Kreditoren file with its number of accounts, or every value DATEV would not take. */
export function writePersonalAccounts(
  file: DatevPersonalAccounts,
): DatevFileResult<{ accounts: number }, PersonalAccountField> {
  const refusals = fileRefusals(file);
  if (refusals.length > 0) return { success: false, error: 'datev_values_refused', refusals };
  return {
    success: true,
    fileName: 'EXTF_DebKred_Stamm.csv',
    bytes: datevFileBytes(PERSONAL_ACCOUNTS, file, null, file.accounts.map(accountRow)),
    totals: { accounts: file.accounts.length },
  };
}
