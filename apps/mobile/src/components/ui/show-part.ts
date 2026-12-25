import { useRef } from 'react';

type Scrolls = { scrollTo: (to: { y: number; animated: boolean }) => void };
/** A part of a screen, which knows where it stands in `content`. */
type Part<Content> = { measureLayout: (content: Content, found: (x: number, y: number) => void) => void };

/** For a screen: its `view` that scrolls, the `content` in it, and what brings a part of that to the top, without motion. */
export function useParts<View extends Scrolls, Content>() {
  const view = useRef<View>(null);
  const content = useRef<Content>(null);
  const show = (part: Part<Content> | null): void => {
    if (!content.current) return;
    part?.measureLayout(content.current, (_x, y) => view.current?.scrollTo({ y, animated: false }));
  };
  return { view, content, show };
}
