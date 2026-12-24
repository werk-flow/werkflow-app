'use client';

import { useRef, useState, type MouseEvent, type ReactElement, type ReactNode, type RefObject } from 'react';
import Link from 'next/link';
import { BadgeInfo, Eye, Lock } from 'lucide-react';

import { ListPreview } from '@/components/shared/list-rows';
import { useListPreview } from '@/components/shared/list-preview';
import { Section } from '@/components/shared/section';
import { Button } from '@/components/ui/button';
import { DOCUMENT_CATEGORY_LABELS, type OrganizationDocument } from '@/lib/documents/types';
import { formatGermanDate } from '@/lib/utils';
import { DocumentOriginLabel } from './document-archive-label';
import {
  getFileTypeLabel,
  getLinkBadges,
  getOriginLabel,
  getUploaderName,
} from './document-library-file-labels';
import { getDocumentHref, getDocumentLinkHref, shouldUseDefaultLinkBehavior } from './document-library-links';

export type DocumentRowPreview = {
  open: boolean;
  /** Some file is open beside the table, so its rows have less room. */
  beside: boolean;
  onToggle: () => void;
  /** The open row's control, which takes the focus back when the preview closes. */
  trigger: RefObject<HTMLButtonElement | null>;
};

export type DocumentPreview = ReturnType<typeof useDocumentPreview>;

/**
 * The one file beside the table. It opens from its row alone, so checking rows never changes it, and
 * reads nothing: the row already holds all it shows. Another `scope` (view, folder, page, search or
 * filter) and a file that left the list close it; it never moves on to a neighbour.
 */
export function useDocumentPreview(documents: readonly OrganizationDocument[], scope: string) {
  const { selected, rowProps } = useListPreview(documents, (document) => document.id);
  const [opened, setOpened] = useState<{ id: string; scope: string } | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const listed = opened?.scope === scope && documents.some(({ id }) => id === opened.id);
  if (opened && !listed) setOpened(null);
  const shown = listed && selected?.id === opened.id ? selected : undefined;

  function close() {
    trigger.current?.focus();
    setOpened(null);
  }

  return {
    shown,
    close,
    rowPreview: (document: OrganizationDocument): DocumentRowPreview => ({
      open: shown?.id === document.id,
      beside: shown !== undefined,
      trigger,
      onToggle: () => {
        if (shown?.id === document.id) return close();
        rowProps(document).onPreview();
        setOpened({ id: document.id, scope });
      },
    }),
  };
}

/** The row's control for the preview, only where the page has room for one. */
export function DocumentPreviewButton({
  name,
  preview,
}: {
  name: string;
  preview: DocumentRowPreview;
}): ReactElement {
  return (
    <Button
      ref={preview.open ? preview.trigger : null}
      type="button"
      variant="ghost"
      size="icon"
      className="hidden 2xl:inline-flex"
      label={`Vorschau von ${name}`}
      aria-expanded={preview.open}
      // The rows select on pointerdown, like for the actions menu.
      onPointerDown={(event) => event.stopPropagation()}
      onClick={preview.onToggle}
    >
      <Eye />
    </Button>
  );
}

function DocumentPreviewFact({ label, children }: { label: string; children: ReactNode }): ReactElement {
  return (
    <div className="flex gap-2.5">
      <dt className="w-24 shrink-0 text-muted-foreground">{label}</dt>
      <dd className="min-w-0 flex-1">{children}</dd>
    </div>
  );
}

function DocumentPreviewLinks({ document }: { document: OrganizationDocument }): ReactElement | null {
  // Hidden while empty: most files have no link, and „Details“ above says how to add one.
  if (document.links.length === 0) return null;
  const labels = getLinkBadges(document);
  return (
    <Section
      title="Verknüpfungen"
      count={document.links.length}
      density="compact"
      state={{
        kind: 'ready',
        content: (
          <ul className="divide-y text-action">
            {document.links.map((link, index) => {
              const href = getDocumentLinkHref(link);
              return (
                <li
                  key={link.id}
                  className="wrap-anywhere"
                  style={{ paddingBlock: 'calc(var(--spacing) * 2.25)' }}
                >
                  {href ? (
                    <Link
                      href={href}
                      prefetch={false}
                      className="rounded-sm font-semibold focus-control hover:underline"
                    >
                      {labels[index]}
                    </Link>
                  ) : (
                    labels[index]
                  )}
                </li>
              );
            })}
          </ul>
        ),
      }}
    />
  );
}

/** What tells one file from another of the same name, without leaving the list. */
export function DocumentLibraryPreview({
  document,
  onClose,
  onOpen,
  onDetails,
}: {
  document: OrganizationDocument;
  onClose: () => void;
  onOpen: (document: OrganizationDocument) => void;
  onDetails: (document: OrganizationDocument) => void;
}): ReactElement {
  const { origin, archive } = document;
  const hasOrigin = getOriginLabel(origin) !== null;
  const keptUntil = archive?.retentionEndsOn;
  return (
    <ListPreview
      number={getFileTypeLabel(document)}
      title={document.displayName}
      href={getDocumentHref(document)}
      link={{
        // The address serves a new tab: a click opens the file in place, without reading the library again.
        prefetch: false,
        onClick: (event: MouseEvent<HTMLAnchorElement>) => {
          if (shouldUseDefaultLinkBehavior(event)) return;
          event.preventDefault();
          onOpen(document);
        },
      }}
      action={{ label: 'Details', icon: BadgeInfo, onClick: () => onDetails(document) }}
      onClose={onClose}
      meta={
        <>
          <span>{DOCUMENT_CATEGORY_LABELS[document.category]}</span>
          <span className="tabular-nums">{formatGermanDate(document.updatedAt)}</span>
          <span className="wrap-anywhere">{getUploaderName(document)}</span>
          {archive?.filedAt && (
            <span className="flex items-center gap-1">
              <Lock aria-hidden="true" className="size-3 shrink-0" />
              Festgeschrieben
            </span>
          )}
        </>
      }
    >
      <DocumentPreviewLinks document={document} />
      {(hasOrigin || keptUntil) && (
        <dl className="grid gap-2.5 text-action">
          {hasOrigin && (
            <DocumentPreviewFact label="Herkunft">
              <DocumentOriginLabel origin={origin} />
            </DocumentPreviewFact>
          )}
          {keptUntil && (
            <DocumentPreviewFact label="Aufbewahrung">bis {formatGermanDate(keptUntil)}</DocumentPreviewFact>
          )}
        </dl>
      )}
    </ListPreview>
  );
}
