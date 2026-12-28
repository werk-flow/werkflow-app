import { Download, ExternalLink, FileCode, FileText } from 'lucide-react';
import type { ReactElement, ReactNode } from 'react';

import {
  MARGIN_SIDES,
  TEXT_FIELD_SECTIONS,
  type MarginPage,
  type MarginSide,
  type TextFieldDefinition,
} from '@/components/settings/document-profile-draft';
import { SETTINGS_CARDS } from '@/components/settings/settings-card-texts';
import { SettingsNote } from '@/components/settings/settings-note';
import { FormPair } from '@/components/shared/form-layout';
import { Button } from '@/components/ui/button';
import { ButtonSkeleton } from '@/components/ui/button-skeleton';
import { Field } from '@/components/ui/field';
import type { FileDropHandlers } from '@/components/ui/file-input';
import { InlinePending } from '@/components/ui/inline-pending';
import { Marker } from '@/components/ui/marker';
import { Skeleton } from '@/components/ui/skeleton';
import type { CompanyFileKind } from '@/lib/company-profile/profile';

// Einstellungen → Dokumente & Briefpapier: what the page and its loading screen share.

export const DETAILS_GROUP = { id: 'firmenangaben', title: 'Firmenangaben' } as const;
export const FILES_GROUP = { id: 'briefpapier', ...SETTINGS_CARDS.letterhead } as const;
export const SAMPLE_GROUP = { id: 'musterangebot', ...SETTINGS_CARDS.sampleOffer } as const;
export const DETAILS_SUBMIT = { label: 'Angaben speichern' } as const;

export const OFFER_VALIDITY = {
  label: 'Gültigkeit in Tagen',
  description: 'So lange gilt ein neues Angebot ab seinem Datum.',
} as const;
export const OFFER_TAX_RATE = {
  label: 'Steuersatz ohne Artikel',
  description: 'Gilt für Positionen, die keinen Artikel mit eigenem Steuersatz haben.',
} as const;

const LETTER_ADVICE =
  'Ein Geschäftsbrief nennt üblicherweise Firma mit Rechtsform, Anschrift, Registergericht und Registernummer, Geschäftsführung oder Inhaber, Steuernummer oder USt-IdNr. und eine Bankverbindung.';

/** What stands above the details: what they are for, then what a letter still lacks. */
export function DetailsIntroduction({
  missing,
  loading = false,
}: {
  missing: readonly string[];
  loading?: boolean;
}) {
  const advice = (
    <div className="grid grid-cols-1 gap-1.5 text-action">
      <Marker name="review" wrap>
        Noch nicht hinterlegt: {missing.join(', ')}.
      </Marker>
      <SettingsNote text={LETTER_ADVICE} />
    </div>
  );
  return (
    <>
      <SettingsNote text="Diese Angaben stehen im Briefkopf und im Fuß jedes Angebots." />
      {/* Hidden while empty: a hint; the letter details are complete. */}
      {missing.length > 0 &&
        (loading ? (
          <Skeleton>
            <div className="invisible">{advice}</div>
          </Skeleton>
        ) : (
          <div role="status">{advice}</div>
        ))}
    </>
  );
}

/** The sections with the text fields; the last one, for new offers, ends with `offerDefaults`. */
export function detailsSections(
  field: (definition: TextFieldDefinition) => ReactElement,
  offerDefaults: ReactElement,
): { title: string; fields: ReactElement }[] {
  return TEXT_FIELD_SECTIONS.map(({ title, rows }, index) => ({
    title,
    fields: (
      <>
        {rows.map(([first, second]) =>
          second ? (
            <FormPair key={first.key}>
              {field(first)}
              {field(second)}
            </FormPair>
          ) : (
            <div key={first.key}>{field(first)}</div>
          ),
        )}
        {index === TEXT_FIELD_SECTIONS.length - 1 && offerDefaults}
      </>
    ),
  }));
}

const MARGIN_PAGES = { firstPageMargins: 'Erste Seite', followingPageMargins: 'Folgeseiten' } as const;

/** The distance an offer keeps from the edges of the stationery; `pages` are those that have some. */
export function marginsSection(
  pages: readonly MarginPage[],
  field: (page: MarginPage, side: MarginSide) => ReactElement,
): { title: string; fields: ReactElement } {
  const [top, right, bottom, left] = MARGIN_SIDES;
  return {
    title: 'Ränder bei Briefpapier',
    fields: (
      <>
        <SettingsNote text="So viel Abstand hält das Angebot zum Papierrand, damit Briefkopf und Fuß deines Briefpapiers frei bleiben." />
        {pages.map((page) => (
          <div
            key={page}
            role="group"
            aria-label={MARGIN_PAGES[page]}
            className="grid grid-cols-1 gap-4 md:gap-4.5"
          >
            <p className="text-action font-semibold">{MARGIN_PAGES[page]}</p>
            <FormPair>
              {field(page, top)}
              {field(page, right)}
            </FormPair>
            <FormPair>
              {field(page, bottom)}
              {field(page, left)}
            </FormPair>
          </div>
        ))}
      </>
    ),
  };
}

export type FileSlot = { kind: CompanyFileKind; label: string; description: string; types: string };

const A4_TYPES = 'PDF, PNG oder JPG im Format A4, höchstens 5\u00a0MB';
export const FILE_SLOTS: readonly FileSlot[] = [
  {
    kind: 'logo',
    label: 'Logo',
    description: 'Steht oben rechts im Briefkopf, wenn kein Briefpapier hinterlegt ist.',
    types: 'PNG oder JPG, höchstens 2\u00a0MB',
  },
  {
    kind: 'stationery_first',
    label: 'Briefpapier erste Seite',
    description: 'Liegt unter der ersten Seite jedes Angebots.',
    types: A4_TYPES,
  },
  {
    kind: 'stationery_following',
    label: 'Briefpapier Folgeseiten',
    description: 'Liegt unter jeder weiteren Seite. Ohne bleiben die Folgeseiten weiß.',
    types: A4_TYPES,
  },
];

/** The following pages' stationery needs the first page's. */
export const FIRST_PAGE_MISSING = 'Lade zuerst das Briefpapier für die erste Seite hoch.';

export function FileSlots({ children }: { children: ReactNode }) {
  return <div className="grid grid-cols-1 gap-5">{children}</div>;
}

/** One file of the letterhead: its name, its controls, then whether it is stored and what it may be. */
export function FileSlotFrame({
  slot,
  status = 'Noch nicht hinterlegt',
  blockedBy = null,
  loading = false,
  pending = false,
  error,
  drop,
  children,
}: {
  slot: FileSlot;
  status?: string | undefined;
  /** Why the slot cannot take a file yet; it stands in place of the controls. */
  blockedBy?: string | null;
  /** Whether a file is stored is not known yet, so the status keeps its place without saying it. */
  loading?: boolean;
  pending?: boolean;
  error?: string | null;
  drop?: FileDropHandlers;
  children: ReactNode;
}) {
  return (
    <div {...drop}>
      <Field
        density="form"
        label={
          <span className="flex items-center gap-2">
            {slot.label}
            <InlinePending active={pending} label={`${slot.label} wird gespeichert`} />
          </span>
        }
        description={
          <>
            {slot.description} <span className={loading ? 'invisible' : undefined}>{status}</span> ·{' '}
            {slot.types}
          </>
        }
        error={error}
      >
        {blockedBy ? (
          <SettingsNote text={blockedBy} loading={loading} />
        ) : (
          <div className="flex flex-wrap gap-2">{children}</div>
        )}
      </Field>
    </div>
  );
}

/** The controls of an empty slot while the page loads. */
export const EMPTY_SLOT_PLACEHOLDER = (
  <>
    <ButtonSkeleton variant="outline" className="md:hidden">
      Hochladen
    </ButtonSkeleton>
    <Skeleton className="hidden h-18 w-full rounded-lg md:block" />
  </>
);

const SAMPLE_NAME = 'Musterangebot.pdf';

/** The sample as a file with its two buttons. Without a `url` it still renders. */
export function SampleFile({ url }: { url?: string | undefined }) {
  const open = (
    <>
      <ExternalLink aria-hidden="true" className="size-4" />
      Öffnen
    </>
  );
  const download = (
    <>
      <Download aria-hidden="true" className="size-4" />
      Herunterladen
    </>
  );
  return (
    <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex min-w-0 items-center gap-3">
        {url ? (
          <FileText aria-hidden="true" className="size-8 shrink-0 text-muted-foreground" />
        ) : (
          <Skeleton className="size-8 shrink-0" />
        )}
        {url ? (
          <div className="min-w-0">
            <p className="truncate text-sm font-medium">{SAMPLE_NAME}</p>
            <p className="text-sm text-muted-foreground">PDF-Datei, wie dein Kunde sie bekommt</p>
          </div>
        ) : (
          <div className="min-w-0 space-y-1">
            <Skeleton className="h-4.5 w-36" />
            <Skeleton className="h-4.5 w-60 max-w-full" />
          </div>
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        {url ? (
          <>
            <Button variant="outline" asChild>
              <a href={url} target="_blank" rel="noreferrer">
                {open}
              </a>
            </Button>
            <Button variant="outline" asChild>
              <a href={url} download={SAMPLE_NAME}>
                {download}
              </a>
            </Button>
          </>
        ) : (
          <>
            <ButtonSkeleton variant="outline">{open}</ButtonSkeleton>
            <ButtonSkeleton variant="outline">{download}</ButtonSkeleton>
          </>
        )}
      </div>
    </div>
  );
}

/** The sample's viewer (components/shared/pdf-frame.tsx) while the page loads. */
export const SAMPLE_VIEWER_PLACEHOLDER = <Skeleton className="h-[70dvh] w-full" />;

/** The route handler that builds the checked Muster-E-Rechnung (ZUGFeRD PDF with EN 16931 XML) for Admin and Büro. */
const SAMPLE_INVOICE_PATH = '/api/musterrechnung';

/** The sample offer, its viewer, and the sample invoice, which does not depend on it. */
export function SampleFrame({ children }: { children: ReactNode }) {
  return (
    <div className="flex flex-col gap-4">
      {children}
      <div>
        <Button variant="link" className="px-0" asChild>
          <a href={SAMPLE_INVOICE_PATH} target="_blank" rel="noreferrer">
            {/* In one element with its words: a button's own icon would bring an inset to the page's left edge. */}
            <span className="inline-flex items-center gap-2">
              <FileCode aria-hidden="true" className="size-4" />
              Muster-E-Rechnung (ZUGFeRD-PDF)
            </span>
          </a>
        </Button>
      </div>
    </div>
  );
}
