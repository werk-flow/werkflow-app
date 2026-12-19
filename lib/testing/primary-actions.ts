// The filled primary actions of a rendered page (werkflow-design, "Color": one filled primary per view and per
// open dialog). Used by the acceptance captures (tests/audit/support/primary-actions.ts) and the drift
// guard (lib/testing/drift/grundlagen.ts).

/** Page audits count main and each dialog separately. A layer audit checks only the marked dialog. */
export function filledPrimaryActions(scope: string | null): { region: string; actions: string[] }[] {
  // Captures disable animations too: inspect the settled background paint.
  for (const animation of document.getAnimations())
    if (animation instanceof CSSTransition && animation.transitionProperty === 'background-color')
      animation.finish();
  const primaryColors = ['--primary', '--primary-hover', '--primary-active'].flatMap((token) =>
    [100, 90, 80].flatMap((opacity) => {
      const sample = document.createElement('span');
      sample.hidden = true;
      sample.style.backgroundColor =
        opacity === 100 ? `var(${token})` : `color-mix(in oklab, var(${token}) ${opacity}%, transparent)`;
      document.body.append(sample);
      const style = getComputedStyle(sample);
      const colors = style.getPropertyValue(token).trim() ? [style.backgroundColor] : [];
      sample.remove();
      return colors;
    }),
  );
  const layers = '[role="dialog"], [role="alertdialog"]';
  const main = document.querySelector('main') ?? document.body;
  const roots = [main, ...Array.from(document.querySelectorAll(layers))];
  const selected = scope ? document.querySelector(scope) : null;
  if (scope && !selected) throw new Error(`Missing primary action scope: ${scope}`);
  return roots.flatMap((root, index) => {
    if (selected && selected !== main && root !== selected) return [];
    const actions = Array.from(root.querySelectorAll<HTMLElement>('button, a[href], [role="button"]'))
      .filter((element) => {
        const box = element.getBoundingClientRect();
        const style = getComputedStyle(element);
        if (box.width === 0 || box.height === 0 || style.visibility === 'hidden') return false;
        for (let ancestor: HTMLElement | null = element; ancestor; ancestor = ancestor.parentElement) {
          if (getComputedStyle(ancestor).opacity === '0') return false;
        }
        if (element.closest('[data-clock-fab]')) return false;
        // Selected input, toggle and tab colors do not promote an action.
        if (element.hasAttribute('aria-pressed')) return false;
        if (['checkbox', 'radio', 'switch', 'tab', 'combobox'].includes(element.getAttribute('role') ?? ''))
          return false;
        if (element.closest(layers) !== (root.matches(layers) ? root : null)) return false;
        return primaryColors.includes(style.backgroundColor);
      })
      .map((element) =>
        (element.getAttribute('aria-label') ?? element.textContent ?? '').trim().replace(/\s+/g, ' '),
      );
    return { region: root === main ? 'main' : `dialog-${index}`, actions };
  });
}
