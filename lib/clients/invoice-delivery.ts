import { contactEmailSchema } from './contact-email';

/** One mailbox or blank, with the same bound as the document sender. */
export const invoiceEmailSchema = contactEmailSchema.refine(
  (value) => value == null || (value.length <= 254 && (value.split('@')[0]?.length ?? 0) <= 64),
);

/** The customer form's invoice email error, before any write. */
export function invoiceEmailError(value: string): string | undefined {
  return invoiceEmailSchema.safeParse(value).success
    ? undefined
    : 'Bitte gib eine gültige Rechnungs-E-Mail mit höchstens 254 Zeichen ein oder lass das Feld leer.';
}
