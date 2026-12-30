import { ChevronDown, SlidersHorizontal, type LucideIcon } from 'lucide-react';
import type { ReactElement } from 'react';

import { ButtonSkeleton } from '@/components/ui/button-skeleton';

// The look of a list's filter buttons, and the same buttons while the page loads. A module of its own: a
// loading view draws them without the popover and the sheet they open.

export type FilterButton = {
  /** Beside an editable date, match its smaller icon and regular label. */
  inline?: boolean;
  label: string;
  icon: LucideIcon;
  /** A multi-select can summarize its values with a count. */
  value: string | number;
};

const inlineIconSize = 'calc(var(--spacing) * 3.75)';
export const INLINE_FILTER_ICON = { width: inlineIconSize, height: inlineIconSize };

const FILTER_SPACE = 'max-w-full gap-1.5 has-[>svg]:px-2.5';

export const FILTER_TRIGGER = `${FILTER_SPACE} border-input text-muted-foreground`;

// The button sizes and spaces its SVG children. An empty SVG measures the hidden
// label just as well, without sending the icon paths again in the loading view.
// The placeholder around it is hidden from assistive technology as a whole.
const ICON_SPACE = <svg />;

/** The label steps back behind its value, which keeps the button's own weight. */
export function FilterWords({
  label,
  icon: Icon,
  inline,
  value,
  loading,
}: FilterButton & { loading?: boolean }): ReactElement {
  const style = inline ? INLINE_FILTER_ICON : undefined;
  const placeholder = inline ? <svg style={style} /> : ICON_SPACE;
  return (
    <>
      {loading ? placeholder : <Icon style={style} />}
      <span className={inline ? 'font-normal' : 'font-medium'}>{`${label}: `}</span>
      {loading ? value : <span className="truncate text-foreground">{value}</span>}
      {loading ? placeholder : <ChevronDown style={style} />}
    </>
  );
}

// Keep the label and count in place when the sheet uses the smaller inline icon.
const INLINE_SHEET_ICON = { ...INLINE_FILTER_ICON, marginInlineEnd: 'calc(var(--spacing) / 4)' };
type SheetButton = { count?: number; inlineIcon?: boolean };

/** The phone's one button for every filter, with the number of active ones. */
export function FilterSheetWords({
  count = 0,
  loading,
  inlineIcon,
}: SheetButton & { loading?: boolean }): ReactElement {
  const style = inlineIcon ? INLINE_SHEET_ICON : undefined;
  return (
    <>
      {loading ? <svg style={style} /> : <SlidersHorizontal style={style} />}
      Filter{count > 0 && <span className="tabular-nums">{count}</span>}
    </>
  );
}

export function ListFiltersSkeleton({ filters }: { filters: readonly FilterButton[] }): ReactElement[] {
  return filters.map((filter) => (
    <ButtonSkeleton key={filter.label} variant="outline" buttonClassName={FILTER_SPACE}>
      <FilterWords {...filter} loading />
    </ButtonSkeleton>
  ));
}

export function ListFilterSheetSkeleton(props: SheetButton): ReactElement {
  return (
    <ButtonSkeleton variant="outline" buttonClassName={FILTER_SPACE}>
      <FilterSheetWords {...props} loading />
    </ButtonSkeleton>
  );
}
