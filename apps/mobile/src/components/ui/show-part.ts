import { useCallback, useRef } from 'react';

type Scrolls = { scrollTo: (to: { y: number; animated: boolean }) => void };
/** A part of a screen, which knows where it stands in `content`. */
type Part<Content> = { measureLayout: (content: Content, found: (x: number, y: number) => void) => void };

/** What stays free above the part: as much as between two sections of a page. */
export const GAP = 16;

/**
 * For a screen: its `view` that scrolls, the `content` in it, and what brings a part of that to the top, without
 * motion. The part stays there while the content around it changes, until the person touches the page.
 */
export function useParts<View extends Scrolls, Content>() {
  const view = useRef<View>(null);
  const content = useRef<Content>(null);
  const shown = useRef<Part<Content>>(null);
  const latest = useRef(0);
  /** Returns the part that holds the page. */
  const contentChanged = useCallback((): Part<Content> | null => {
    const request = ++latest.current;
    const part = shown.current;
    if (!content.current) return part;
    part?.measureLayout(content.current, (_x, y) => {
      if (request === latest.current && shown.current === part)
        view.current?.scrollTo({ y: Math.max(0, y - GAP), animated: false });
    });
    return part;
  }, []);
  const show = useCallback(
    (part: Part<Content> | null): Part<Content> | null => {
      shown.current = part;
      return contentChanged();
    },
    [contentChanged],
  );
  const touched = (): void => {
    shown.current = null;
  };
  return { view, content, show, contentChanged, touched };
}
