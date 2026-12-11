/** Browser-only measurements, serialized by Playwright without application imports. */
export function interactionTargets(
  root: Element,
): { path: string; small: boolean; smallText: boolean; hidden: boolean; name: string; owner: string }[] {
  function pathOf(element: Element): string {
    const parts: string[] = [];
    let current: Element | null = element;
    while (current && current !== root) {
      const parent: Element | null = current.parentElement;
      if (!parent) return '';
      parts.unshift(
        `${current.tagName.toLowerCase()}:nth-child(${Array.from(parent.children).indexOf(current) + 1})`,
      );
      current = parent;
    }
    return parts.join(' > ');
  }
  const selector =
    'button, a[href], input:not([type="hidden"]), textarea, select, summary, [role="button"], [role="tab"], [role="checkbox"], [role="switch"], [role="menuitem"], [role="radio"], [role="combobox"], [role="slider"], [tabindex]:not([tabindex="-1"]), [data-slot="list-row"]';
  return Array.from(root.querySelectorAll('*')).flatMap((element) => {
    const reactEvents = Object.keys(element)
      .filter((key) => key.startsWith('__reactProps'))
      .some((key) => {
        const props: unknown = Reflect.get(element, key);
        return (
          props !== null &&
          typeof props === 'object' &&
          (('onClick' in props && typeof props.onClick === 'function') ||
            ('onPointerDown' in props && typeof props.onPointerDown === 'function') ||
            ('onMouseDown' in props && typeof props.onMouseDown === 'function'))
        );
      });
    if (!element.matches(selector) && !reactEvents && !(element instanceof HTMLElement && element.onclick))
      return [];
    if (
      !(element instanceof HTMLElement) ||
      element.matches(':disabled, [aria-disabled="true"]') ||
      element.closest('[inert], [aria-hidden="true"]')
    )
      return [];
    const rect = element.getBoundingClientRect();
    const style = getComputedStyle(element);
    if (rect.width < 1 || rect.height < 1 || style.display === 'none') return [];
    let hidden = false;
    for (let ancestor: Element | null = element; ancestor; ancestor = ancestor.parentElement) {
      const paint = getComputedStyle(ancestor);
      if (paint.visibility === 'hidden' || Number(paint.opacity) === 0) hidden = true;
    }
    const textInput = element.matches(
      'textarea, input:not([type="checkbox"]):not([type="radio"]):not([type="range"]):not([type="file"]):not([type="color"]):not([type="button"]):not([type="submit"])',
    );
    const triggerId = element.closest('[role=menu]')?.getAttribute('aria-labelledby');
    const trigger = triggerId ? document.getElementById(triggerId) : null;
    const owner =
      (trigger ?? element).closest(
        '[data-slot="list-row"], tr, [data-slot="card"], [role="row"], section, main',
      ) ?? root;
    return [
      {
        path: pathOf(element),
        small: rect.width < 44 || rect.height < 44,
        smallText: textInput && parseFloat(style.fontSize) < 16,
        hidden,
        owner: pathOf(owner),
        name: (element.getAttribute('aria-label') ?? element.textContent ?? '').trim(),
      },
    ];
  });
}

/** Arms before the input arrives and samples inside its very next animation frame. */
export function armInteractionProbe(element: Element): { before: string; next: Promise<string> } {
  function paint(): string {
    const nodes = [element, ...element.querySelectorAll('*')];
    const paint = nodes.flatMap((node) => {
      const rect = node.getBoundingClientRect();
      if (!rect.width || !rect.height) return [];
      for (let ancestor: Element | null = node; ancestor; ancestor = ancestor.parentElement) {
        const style = getComputedStyle(ancestor);
        if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0)
          return [];
      }
      const style = getComputedStyle(node);
      const text = Array.from(node.childNodes)
        .filter((child) => child.nodeType === Node.TEXT_NODE)
        .map((child) => child.textContent)
        .join('')
        .trim();
      const hasBorder = [
        style.borderTopWidth,
        style.borderRightWidth,
        style.borderBottomWidth,
        style.borderLeftWidth,
      ].some((width) => parseFloat(width) > 0);
      const hasOutline = style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) > 0;
      return [
        [
          rect.x,
          rect.y,
          rect.width,
          rect.height,
          text,
          text ? style.color : '',
          style.backgroundColor,
          style.backgroundImage,
          hasBorder ? style.borderColor : '',
          style.boxShadow,
          hasOutline ? style.outlineColor : '',
          hasOutline ? style.outlineWidth : '',
          style.opacity,
          style.transform === 'none' ? '' : style.transform,
          node instanceof SVGElement ? style.fill : '',
          node instanceof SVGElement ? style.stroke : '',
        ].join('|'),
      ];
    });
    const layers = Array.from(
      document.querySelectorAll('[role="dialog"], [role="menu"], [role="listbox"], [data-slot="spinner"]'),
    ).filter((node) => {
      const rect = node.getBoundingClientRect();
      const style = getComputedStyle(node);
      return rect.width > 0 && rect.height > 0 && style.visibility !== 'hidden' && Number(style.opacity) > 0;
    });
    return JSON.stringify({ paint, layers: layers.map((node) => node.outerHTML) });
  }
  const before = paint();
  const next = new Promise<string>((resolve) => {
    document.addEventListener('pointerdown', () => requestAnimationFrame(() => resolve(paint())), {
      capture: true,
      once: true,
    });
  });
  return { before, next };
}
