'use client';

import { useState } from 'react';

import { ErrorText } from '@/components/ui/error-text';
import { Field } from '@/components/ui/field';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { useJobEntityOptions } from '@/hooks/use-job-entity-options';
import {
  appendTextBlock,
  MAX_TEXT_BLOCK_CHARACTERS,
  type TextBlockKind,
} from '@/lib/price-catalog/text-blocks';

/**
 * „Textbaustein einfügen“ beside an offer's opening, closing or a Position's
 * description: the picked Textbaustein's text is copied after the field's
 * text, which the office can change before it saves. A text that would grow
 * past the field's limit is refused with nothing cut.
 */
export function TextBlockPicker({
  kind,
  id,
  label,
  current,
  onInsert,
  disabled,
}: {
  kind: TextBlockKind;
  id: string;
  /** The accessible name, naming the field it fills. */
  label: string;
  /** The field's text now. */
  current: string;
  onInsert: (text: string) => void;
  disabled: boolean;
}) {
  const [error, setError] = useState<string | null>(null);
  const search = useJobEntityOptions({ kind: 'offer-text-blocks', purpose: `text-${kind}` }, []);

  const insert = (textBlockId: string) => {
    const text = search.options.find((option) => option.value === textBlockId)?.description;
    if (!text) return;
    const next = appendTextBlock(current, text, MAX_TEXT_BLOCK_CHARACTERS);
    if (next === null) {
      setError(
        `Mit diesem Textbaustein hätte der Text mehr als ${String(MAX_TEXT_BLOCK_CHARACTERS)} Zeichen. Kürze ihn zuerst.`,
      );
      return;
    }
    setError(null);
    onInsert(next);
  };

  return (
    <div className="min-w-0 max-w-full space-y-1 sm:w-80">
      <Field density="form" label={label} htmlFor={id} hideLabel className="grid-cols-1">
        <SearchableSelect
          id={id}
          ariaLabel={label}
          value=""
          onChange={insert}
          options={search.options}
          onSearchChange={search.onSearchChange}
          loading={search.loading}
          loadFailure={search.loadFailure}
          onLoadMore={search.onLoadMore}
          disabled={disabled}
          placeholder="Textbaustein einfügen…"
          searchPlaceholder="Name oder Text…"
          emptyMessage="Kein Textbaustein gefunden"
        />
      </Field>
      <ErrorText>{error}</ErrorText>
    </div>
  );
}
