'use client';

import { createElement, useState, type ComponentType } from 'react';

type FailedLoad = (error: unknown) => never;

/**
 * A section loaded with `next/dynamic` that asks for its code again after a failed download.
 * `next/dynamic` keeps a failure until a reload, so „Erneut versuchen“ on the page's error would fail again.
 * `create` builds the section and hands its download's failure to `failed`. A section on screen keeps its
 * own failed attempt, which the page's error shows; only the next one to mount starts a new download.
 */
export function lazySection<P extends object>(
  create: (failed: FailedLoad) => ComponentType<P>,
): ComponentType<P> {
  function attempt(): ComponentType<P> {
    return create((error) => {
      current = attempt();
      throw error;
    });
  }
  let current = attempt();

  return function LazySection(props: P) {
    const [Section] = useState(() => current);
    return createElement(Section, props);
  };
}
